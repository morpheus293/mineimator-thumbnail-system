import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import { aimRotation, expandRigs, scaledAnchor, vector } from "./scene-rig.mjs";
import { shadowTexture } from "./shadow-texture.mjs";
import { blobShadow, expandBlobShadows } from "./blob-shadow.mjs";
import { openNativeAssets, nativeTemplate } from "./native-assets.mjs";
import { catalogAssetDirectory } from "./asset-registry.mjs";
import { readJson as read, writeJson, sha256, pngDimensions } from "./files.mjs";
import { modelTextures } from "./project-files.mjs";
import { readScenerySources, sceneryResource, scenerySourcePath, stageScenery, validateScenerySources } from "./scenery.mjs";
import { readMeshBundle, meshTemplate, meshTimelineSettings } from "./mesh-bundle.mjs";
import { expandEnvironment } from "./environment-scene.mjs";
import { manifestWorldResource } from "./imported-world.mjs";
import { axes,fileAxes } from "./math.mjs";

const fail = message => { throw new Error(message); };

function offsetOriginForAnchor(pose, anchor) {
  const offset = scaledAnchor(anchor,axes.map(axis=>pose["SCA_"+axis]),axes.map(axis=>pose["ROT_"+axis]));
  for (const [i,axis] of axes.entries()) pose["POS_"+axis] -= offset[i];
}

export function build(scenePath, catalogPath, projectPath, nativeAssets, inputs = {}) {
  const start = performance.now();
  if (projectPath === undefined) [catalogPath, projectPath] = [undefined, catalogPath];
  if (!projectPath || path.extname(projectPath) !== ".miproject") throw Error("Usage: node build-project.mjs SCENE.json [CATALOG.json] OUTPUT.miproject");
  const sceneManifest = inputs.scene ?? read(scenePath);
  const catalog = inputs.catalog ?? (catalogPath === undefined ? {schema:1, assets:{}} : read(catalogPath));
  const hasEnvironment = Object.hasOwn(sceneManifest,"environment");
  const manifestObjects = hasEnvironment && sceneManifest.objects === undefined ? [] : sceneManifest.objects;
  if (catalog.schema !== 1 || !catalog.assets || !Array.isArray(manifestObjects) || !sceneManifest.name)
    fail("Expected a valid scene and asset catalog.");
  const environmentStart = performance.now();
  const environment = hasEnvironment ? expandEnvironment(sceneManifest.environment,manifestObjects) : undefined;
  const environmentMs = hasEnvironment ? performance.now()-environmentStart : undefined;
  if (!environment && manifestObjects.some(item=>Object.hasOwn(item,"ground"))) fail("ground requires an environment");
  const scene = expandBlobShadows({...sceneManifest,objects:environment?.objects ?? manifestObjects});
  const output = path.dirname(path.resolve(projectPath));
  const sceneDirectory = path.dirname(path.resolve(scenePath));
  const scenerySources = inputs.scenerySources ?? readScenerySources(scene.objects, sceneDirectory);
  validateScenerySources(scenerySources);
  const calibrationFile = scene.calibrationFile ? read(path.resolve(sceneDirectory,scene.calibrationFile)) : undefined;
  if (calibrationFile && (calibrationFile.schema !== 1 || !calibrationFile.assets ||
      typeof calibrationFile.assets !== "object" || Array.isArray(calibrationFile.assets)))
    fail("Invalid calibration file. Expected schema 1 and an assets map.");
  const calibrationMap = calibrationFile?.assets ?? {};
  const [width, height] = scene.size ?? [1920, 1080];
  if (![width, height].every(n => Number.isInteger(n) && n > 0)) fail("Image dimensions must be positive integers.");

  const templates = [], resources = [], timelines = [];
  const siblingCount = new Map(), loaded = new Map(), exports = new Map();
  const nativeTemplates = new Map(), nativeFiles = new Map(), nativeResources = new Set();
  const sceneryTemplates = new Map();
  const crisp = { texture_blur: false, texture_filtering: false };
  function timeline(name, type, values, parent = "", extra = {}) {
    const index = siblingCount.get(parent) ?? 0;
    siblingCount.set(parent, index + 1);
    const item = {
      id: "t" + (timelines.length + 1), name, type, parent, parent_tree_index: index,
      default_values: {}, keyframes: { "0": values }, ...extra
    };
    timelines.push(item);
    return item;
  }
  function loadAsset(id) {
    if (loaded.has(id)) return loaded.get(id);
    if (!/^[a-z0-9][a-z0-9._-]{0,62}$/.test(id)) fail("Invalid asset id " + id);
    if (!Object.hasOwn(catalog.assets, id)) fail("Asset is missing from the catalog: " + id);
    const asset = catalog.assets[id];
    const directory = catalogAssetDirectory(catalogPath??scenePath,asset.directory);
    const staged = (file,sidecar=false) => {
      const source = path.join(directory,file);
      if ((!sidecar&&path.basename(file)!==file)||!fs.statSync(source,{throwIfNoEntry:false})?.isFile())
        fail("Invalid or missing cached asset file for " + id + ": " + source);
      exports.set(file,source);
      return file;
    };
    const resource = "res_" + id, template = "lib_" + id;
    const result = { asset, template };
    if(asset.type==='mesh') {
      const bundle=readMeshBundle(directory,asset.files.carrier.name);
      for(const name of Object.keys(bundle.hashes))staged(name);
      const binding=meshTemplate(id,bundle.filename,bundle.texture);
      result.template=binding.template.id;
      templates.push(binding.template);
      resources.push(...binding.resources);
      loaded.set(id,result);
      return result;
    }
    staged(asset.texture);
    if (asset.type === "sprite") {
      resources.push({ id: resource, type: "texture", filename: asset.texture });
      templates.push({ id: template, type: "surface", name: id, shape: { tex: resource, face_camera: true } });
    } else if (asset.type === "model") {
      staged(asset.model);
      result.model = read(path.join(directory, asset.model));
      if (result.model.texture !== asset.texture) fail("Model texture does not match cached texture: " + id);
      for(const texture of modelTextures(result.model))staged(texture,true);
      resources.push({ id: resource, type: "model", filename: asset.model });
      templates.push({ id: template, type: "model", name: result.model.name, model: resource });
    } else fail("Unrecognized catalog asset type: " + asset.type);
    loaded.set(id, result);
    return result;
  }
  function values(item) {
    const [x,y,z] = vector(item.position ?? [0,0,0], "position");
    const [rx,ry,rz] = vector(item.rotation ?? [0,0,0], "rotation");
    const scale = item.scale ?? 1;
    const [sx,sy,sz] = vector(typeof scale === "number" ? [scale,scale,scale] : scale, "scale");
    if ([sx,sy,sz].some(n=>n <= 0)) fail("Scale must be positive.");
    return { POS_X:x, POS_Y:y, POS_Z:z, ROT_X:rx, ROT_Y:ry, ROT_Z:rz, SCA_X:sx, SCA_Y:sy, SCA_Z:sz, ...item.values };
  }
  const fov = scene.camera?.fov ?? 47.5;
  if (typeof fov !== "number" || fov < 1 || fov >= 179) fail("Camera FOV must be between 1 and 179 degrees.");
  const camera = timeline("Thumbnail camera", "camera", { ...values(scene.camera ?? {}), CAM_FOV:fov });
  const objects = scene.objects.map(item => {
    const defaults = catalog.assets[item.asset]?.metadata?.sceneDefaults;
    return defaults ? {...defaults, ...item} : item;
  });
  objects.push(...(inputs.rigObjects??expandRigs(scene.firstPersonRigs ?? [])));
  const objectIds = new Map();
  const outputIds = new Map([["camera",camera.id]]);
  for (const item of objects) {
    if (item.id === undefined) continue;
    if (typeof item.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(item.id) ||
        item.id === "camera" || objectIds.has(item.id)) fail("Invalid, reserved, or duplicate object id: " + item.id);
    objectIds.set(item.id,item);
    outputIds.set(item.id,"scene_"+item.id);
  }
  const ordered = [], visiting = new Set(), visited = new Set();
  function visit(item) {
    if (visited.has(item)) return;
    if (visiting.has(item)) fail("Object hierarchy contains a cycle at " + item.id);
    visiting.add(item);
    if (item.space !== undefined && !["parent","camera"].includes(item.space)) fail("Unknown positioning space: " + item.space);
    if (item.space === "camera" && item.parent && item.parent !== "camera") fail("Camera-space position requires the camera as parent.");
    const parent = item.parent;
    if (parent && parent !== "camera") {
      if (!objectIds.has(parent)) fail("Unknown parent: " + parent);
      visit(objectIds.get(parent));
    }
    visiting.delete(item);
    visited.add(item);
    ordered.push(item);
  }
  for (const item of objects) visit(item);

  const nativeObjects = ordered.filter(item => Object.hasOwn(item, "native"));
  for (const item of nativeObjects) {
    if (Object.hasOwn(item, "asset") || item.type === "group") fail("native is exclusive with asset and group");
    if (["length", "aim", "calibration", "anchorGrip"].some(key => Object.hasOwn(item, key)))
      fail("Native objects do not use catalog sizing or grip calibration");
  }
  const selectors = [...new Set([...nativeObjects.map(item=>item.native),...(environment?.palette ?? [])])];
  const resolved = selectors.length ? (nativeAssets ??= openNativeAssets()).resolveBatch(selectors) : [];
  const nativeBySelector = new Map(selectors.map((selector,index)=>[selector,resolved[index]]));

  function addModelParts(root, parts, item, shadow, label, native = false) {
    const used = new Set();
    function visitParts(parts, parent) {
      for (const part of parts ?? []) {
        if (used.has(part.name)) fail("Repeated model part " + part.name + " in " + label);
        used.add(part.name);
        const child = timeline(part.name, "bodypart", item.pose?.[part.name] ?? {}, parent, {
          temp:root.temp, model_part_name:part.name, part_of:root.id, ...crisp, ...shadow,
          ...(native ? {scale_resize:false} : {}),
          inherit:{ position:true, rotation:true, scale:true, color:true, alpha:true, texture:true, surface:true, subsurface:true, visibility:true, rot_point:true,
            ...(native ? {bend:true, glow_color:true, select:true, pose:true} : {}) }
        });
        root.parts.push(child.id);
        visitParts(part.parts, child.id);
      }
    }
    visitParts(parts, root.id);
    for (const key of Object.keys(item.pose ?? {})) if (!used.has(key)) fail("Unknown pose part " + key + " in " + label);
  }

  function stageNativeFile(bytes, extension) {
    const digest = sha256(bytes);
    const filename = "_native-" + digest + extension;
    nativeFiles.set(filename, bytes);
    return {digest, filename};
  }

  function nativeResource(type, {digest, filename}) {
    const id = "res_native_" + type + "_" + digest;
    if (!nativeResources.has(id)) {
      resources.push({id, type, filename});
      nativeResources.add(id);
    }
    return id;
  }

  function loadNative(asset, repeat) {
    const key = JSON.stringify([asset.kind, asset.name, asset.kind === "item" || asset.kind === "texture" ? asset.id : "",
      Object.entries(asset.state).sort(), repeat]);
    if (nativeTemplates.has(key)) return nativeTemplates.get(key);
    const id = "lib_native_" + nativeTemplates.size;
    let fields;
    if (asset.kind === "texture") {
      pngDimensions(asset.bytes);
      const resource = nativeResource("texture", stageNativeFile(asset.bytes, ".png"));
      fields = {type:"surface", shape:{tex:resource, face_camera:true}};
    } else if (asset.localModel) {
      pngDimensions(asset.modelTexture);
      const texture = stageNativeFile(asset.modelTexture, ".png").filename;
      const model = JSON.stringify({...asset.localModel, texture});
      fields = {type:"model", model:nativeResource("model", stageNativeFile(model, ".mimodel"))};
    } else fields = nativeTemplate(asset);
    // Adapted from Wallecabj12's mineimator-mcp add_block. See references/mineimator-mcp.LICENSE.
    if (repeat) Object.assign(fields.block, {repeat_enable:true, repeat:fileAxes(repeat)});
    const template = {id, name:asset.id, ...fields};
    templates.push(template);
    nativeTemplates.set(key, template);
    return template;
  }

  function loadScenery(selector) {
    const sourcePath = scenerySourcePath(selector, sceneDirectory);
    const source = scenerySources.get(sourcePath);
    const pack = (nativeAssets ??= openNativeAssets()).pack();
    const {resource, meshCache} = sceneryResource(source, selector, pack);
    const existing = sceneryTemplates.get(resource.id);
    if (existing) return existing.template;
    const template = {
      id:"lib_scenery_" + sceneryTemplates.size, type:"scenery", scenery:resource.id,
      name:path.basename(sourcePath, path.extname(sourcePath)),
      block:{tex:"default", tex_material:"default", tex_normal:"default"}
    };
    resources.push(resource);
    templates.push(template);
    sceneryTemplates.set(resource.id, {template, resource, meshCache, source});
    return template;
  }

  for (const item of ordered) {
    const native = nativeBySelector.get(item.native);
    const hasScenery = Object.hasOwn(item, "scenery");
    if (hasScenery && (native || Object.hasOwn(item, "asset") || item.type === "group"))
      fail("scenery is exclusive with native, asset and group");
    const hasRepeat = Object.hasOwn(item, "repeat"), hasCorner = Object.hasOwn(item, "corner");
    if ((hasRepeat || hasCorner) && native?.kind !== "block") fail("repeat and corner require a native block");
    const repeat = hasRepeat ? vector(item.repeat, "repeat") : undefined;
    if (repeat && (!repeat.every(n => Number.isSafeInteger(n) && n > 0) ||
        !Number.isSafeInteger(repeat[0] * repeat[1] * repeat[2])))
      fail("repeat needs three positive integers with a safe total block count");
    if (item.castShadow !== undefined && typeof item.castShadow !== "boolean") fail("castShadow must be true or false.");
    const parent = item.space === "camera" ? camera.id : outputIds.get(item.parent) ?? "";
    const fields = {
      ...(item.id === undefined ? {} : {id:outputIds.get(item.id)}),
      ...(parent ? {scale_resize:false} : {})
    };
    const shadow = item.castShadow === undefined ? {} : {shadows:item.castShadow};
    const pose = values(item);
    if (hasCorner) {
      if (Object.hasOwn(item, "position") || item.space === "camera" ||
          ["POS_X","POS_Y","POS_Z"].some(key => Object.hasOwn(item.values ?? {}, key)))
        fail("corner requires parent-space placement without position or POS_* overrides");
      const corner = vector(item.corner, "corner");
      const [x,y] = repeat ?? [1,1,1];
      // The default block pivot is the bottom center of the full footprint.
      const scale = vector([pose.SCA_X,pose.SCA_Y,pose.SCA_Z], "corner scale");
      if (scale.some(n => n <= 0)) fail("corner scale must be positive");
      const rotation = vector([pose.ROT_X,pose.ROT_Y,pose.ROT_Z], "corner rotation");
      const offset = scaledAnchor([x*8,y*8,0], scale, rotation);
      [pose.POS_X,pose.POS_Y,pose.POS_Z] = vector(corner.map((n,i) => n + offset[i]), "corner pivot");
    }
    if (item.space === "camera") {
      const [right,up,depth] = vector(item.position ?? [0,0,0],"camera-space position");
      Object.assign(pose,{POS_X:-right,POS_Y:depth,POS_Z:up});
    }
    if (item.ground?.anchor && (item.type === "group" || hasScenery || native))
      offsetOriginForAnchor(pose,item.ground.anchor);
    if (item.type === "group") {
      timeline(item.name ?? item.id ?? "Group","folder",pose,parent,fields);
      continue;
    }
    if (hasScenery) {
      const {id:temp,name} = loadScenery(item.scenery);
      timeline(item.name ?? name, "scenery", pose, parent, {temp, ...crisp, ...fields, ...shadow});
      continue;
    }
    if (native) {
      const asset = native;
      if (Object.hasOwn(item, "pose") && (!asset.parts || !item.pose || typeof item.pose !== "object" || Array.isArray(item.pose)))
        fail("Native pose requires a model and a map of part names to keyframes");
      const {id:temp, type} = loadNative(asset, repeat);
      const sprite = type === "surface" ? {backfaces:true, shadows:false, ssao:false} : {};
      const root = timeline(item.name ?? asset.id, type, pose, parent, {temp, ...sprite, ...crisp, ...fields, ...shadow,
        ...(asset.parts && {parts:[]})});
      if (asset.parts) addModelParts(root, asset.parts, item, shadow, asset.id, true);
      continue;
    }
    const { asset, template, model } = loadAsset(item.asset);
    if (item.length !== undefined) {
      const sourceLength = asset.metadata?.length;
      if (!(sourceLength > 0 && Number.isFinite(item.length) && item.length > 0)) fail("Length sizing requires a converted model and a positive target length.");
      pose.SCA_X = pose.SCA_Y = pose.SCA_Z = item.length / sourceLength;
    }
    const label = item.name ?? item.asset;
    const stored = Object.hasOwn(calibrationMap,item.asset) ? calibrationMap[item.asset] : {};
    const calibration = {...stored,...item.calibration};
    if (item.aim) {
      if (item.rotation !== undefined || ["ROT_X","ROT_Y","ROT_Z"].some(key=>Object.hasOwn(item.values ?? {},key)))
        fail(label+" has both aim and explicit rotation. Use correctiveRotation to refine its aim.");
      const [rx,ry,rz] = aimRotation(item.aim,calibration,asset.metadata,label);
      Object.assign(pose,{ROT_X:rx,ROT_Y:ry,ROT_Z:rz});
    }
    if (item.anchorGrip) {
      const grip = vector(calibration.gripAnchor,label+" gripAnchor");
      offsetOriginForAnchor(pose,grip);
    }
    if (item.ground?.anchor) offsetOriginForAnchor(pose,item.ground.anchor);
    if (asset.type === "sprite") {
      timeline(label, "surface", pose, parent, { temp:template, backfaces:true, shadows:false, ssao:false, ...crisp, ...fields, ...shadow });
      continue;
    }
    if(asset.type==='mesh'){
      timeline(label,'scenery',pose,parent,{temp:template,...crisp,...fields,...shadow,...meshTimelineSettings});
      continue;
    }
    const root = timeline(label, "model", pose, parent, { temp:template, parts:[], ...crisp, ...fields, ...shadow });
    addModelParts(root, model.parts, item, shadow, item.asset);
  }
  const groundShadows = scene.groundShadows ?? [];
  if (!Array.isArray(groundShadows)) fail("groundShadows must be an array.");
  const shadowFile = "_thumbnail-contact-shadow.png";
  if (groundShadows.length) {
    resources.push({id:"res_contact_shadow",type:"texture",filename:shadowFile});
    templates.push({id:"lib_contact_shadow",type:"surface",name:"Ground contact shadow",shape:{tex:"res_contact_shadow",face_camera:false}});
  }
  for (const item of groundShadows) {
    const shadow=blobShadow(item);
    timeline(item.name ?? "Ground contact shadow","surface",shadow.values,"",{
      temp:"lib_contact_shadow",...shadow.settings});
  }
  let terrainCache;
  if (scene.world) {
    const world = scene.world;
    if (world.castShadow !== undefined && typeof world.castShadow !== "boolean") fail("world.castShadow must be true or false.");
    const from = vector(world.from, "world.from"), to = vector(world.to, "world.to");
    if (![...from, ...to].every(Number.isInteger) || from.some((n,i)=>to[i]<=n || to[i]-n>1024))
      fail("World bounds must be increasing integer coordinates, at most 1024 blocks per axis.");
    const resource=inputs.worldResource??manifestWorldResource(world,scenePath);
    terrainCache=resource.filename+".meshcache";
    resources.push(resource);
    templates.push({id:"lib_world",type:"scenery",name:world.name ?? "Minecraft world",scenery:"res_world",block:{tex:"default"}});
    timeline(world.name ?? "Minecraft world","scenery",values(world),"",{
      temp:"lib_world",rot_point_custom:true,rot_point:[0,0,0],...crisp,
      ...(world.castShadow === undefined ? {} : {shadows:world.castShadow})
    });
  }
  const project = {
    format:34, created_in:"2.0.2",
    project:{ name:scene.name,description:scene.description ?? "",video_width:width,video_height:height,video_keep_aspect_ratio:true,view_main_camera:camera.id,view_second_camera:-4 },
    render:{ render_distance:4200,render_ssao:true,render_ssao_radius:5,render_shadows:true,render_shadows_sun_buffer_size:4096,render_aa:true,render_aa_power:4,render_texture_filtering:false,render_transparent_block_texture_filtering:false,...scene.render },
    background:{ ground_show:!scene.world&&!hasEnvironment,sky_color:"#83cdf7",sky_time:-38,sky_rotation:123,sunlight_strength:1.3,sunlight_angle:1.15,ambient_color:"#8e9ab3",
      sky_clouds_show:true,sky_clouds_mode:"faded",sky_clouds_height:164,sky_clouds_size:100,sky_clouds_thickness:3,sky_clouds_speed:0,
      fog_show:true,fog_sky:true,fog_color_custom:true,fog_color:"#bddff6",fog_distance:2400,fog_size:1360,...scene.background },
    templates,timelines,resources,markers:[]
  };
  fs.mkdirSync(output,{recursive:true});
  for (const {resource, source} of sceneryTemplates.values()) stageScenery(output, resource.filename, source.bytes);
  for (const [file,bytes] of nativeFiles) fs.writeFileSync(path.join(output,file),bytes);
  for (const [file,source] of exports) {
    const destination=path.join(output,file);
    if (path.resolve(source)!==destination){
      fs.mkdirSync(path.dirname(destination),{recursive:true});
      fs.copyFileSync(source,destination);
    }
  }
  if (groundShadows.length) fs.writeFileSync(path.join(output,shadowFile),shadowTexture());
  writeJson(projectPath,project);
  const scenery = [...sceneryTemplates.values()].map(({resource, meshCache, source}) => ({
    filename:resource.filename, meshCache, sourceSha256:source.sha256, randomize:resource.randomize
  }));
  const dependencies = [...new Set([...nativeFiles.keys(), ...exports.keys(), ...scenery.map(item => item.filename),
    ...(groundShadows.length ? [shadowFile] : [])])];
  return {
    project:path.resolve(projectPath), width, height, assets:loaded.size+nativeTemplates.size+scenery.length,
    objects:scene.objects.length, timelineCount:timelines.length, terrainCache:terrainCache??null,
    dependencies, scenery, ...(environment && {environment:environment.stats,environmentMs}),
    constructionMs:performance.now()-start
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
try { console.log(JSON.stringify(build(...process.argv.slice(2)))); } catch(error) { console.error(error.message); process.exitCode=1; }
}


