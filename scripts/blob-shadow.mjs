import {vector} from './scene-rig.mjs';

// Ground-only diffuse contact overlay. Native BLEND=0, never multiply/add.
export function blobShadow(item) {
  const [x,y,z]=vector(item.position,'blob shadow position');
  const radius=item.radius??[12,6];
  const radii=Array.isArray(radius)?radius:[radius,radius];
  const opacity=item.opacity??.35,heading=item.heading??0,bias=item.bias??.04;
  if(radii.length!==2||radii.some(n=>!Number.isFinite(n)||n<=0)||
    !Number.isFinite(opacity)||opacity<0||opacity>1||!Number.isFinite(heading)||!Number.isFinite(bias)||bias<0)
    throw Error('Blob shadow requires positive radius, nonnegative bias and opacity in [0,1]');
  return {
    values:{POS_X:x,POS_Y:y,POS_Z:z+bias,ROT_X:90,ROT_Y:0,ROT_Z:heading,
      SCA_X:radii[0]/8,SCA_Y:1,SCA_Z:radii[1]/8,ALPHA:opacity,
      EMISSIVE:0,METALLIC:0,ROUGHNESS:1,RGB_MUL:'#000000',MIX_COLOR:'#000000',MIX_PERCENT:1},
    settings:{backfaces:true,shadows:false,ssao:false,fog:false,rot_point_custom:true,
      rot_point:[0,0,0],alpha_mode:0,blend_mode:'normal',texture_blur:true,texture_filtering:false}
  };
}

// Resolve object shorthand once, before native hierarchy/rig expansion.
export function expandBlobShadows(scene) {
  const groundShadows=[...(scene.groundShadows??[])];
  const objects=scene.objects.map(item=>{
    if(item.blobShadow===undefined||item.blobShadow===false)return item;
    const options=item.blobShadow===true?{}:item.blobShadow;
    if(!options||typeof options!=='object'||Array.isArray(options))throw Error('blobShadow must be true, false, or an options object');
    if(!options.position&&(item.parent||item.space==='camera'||Object.hasOwn(item,'corner')))
      throw Error('Parented, camera-space, and corner-placed objects need explicit world-space blobShadow.position');
    const position=options.position??[...(item.position??[0,0,0]).slice(0,2),options.groundZ??0];
    const shadow={name:'Blob shadow – '+(item.name??item.id??item.asset),...options,position};
    blobShadow(shadow);groundShadows.push(shadow);
    return {...item,castShadow:item.castShadow??false};
  });
  return {...scene,objects,groundShadows};
}
