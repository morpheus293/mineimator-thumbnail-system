param([string]$Archive)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$request=[Console]::In.ReadToEnd() | ConvertFrom-Json
$zip=[IO.Compression.ZipFile]::OpenRead($Archive)
try {
  if($zip.Entries.Count -gt 100000) {throw 'Mod JAR exceeds the entry limit'}
  $exact=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
  foreach($entry in $zip.Entries) {
    if(!$entry.Name) { continue }
    $key=$entry.FullName.Replace('\','/')
    if(!$exact.TryAdd($key,$entry)) {throw "Duplicate mod JAR entry $key"}
  }
  $result=[ordered]@{}
  foreach($name in $request.entries) {
    if(!$exact.ContainsKey($name) -or $exact[$name].FullName -cne $name) {continue}
    $entry=$exact[$name]
    if($entry.Length -lt 1 -or $entry.Length -gt 8388608) {throw "Invalid mod JAR entry size for $name"}
    $stream=$entry.Open()
    try {
      $bytes=[byte[]]::new([int]$entry.Length)
      $offset=0
      while($offset -lt $bytes.Length) {
        $n=$stream.Read($bytes,$offset,$bytes.Length-$offset)
        if(!$n) {throw "Truncated mod JAR entry $name"}
        $offset+=$n
      }
      if($stream.ReadByte() -ne -1) {throw "Invalid mod JAR entry length for $name"}
      if($name.EndsWith('.png',[StringComparison]::Ordinal)) {
        if($bytes.Length -lt 33 -or [BitConverter]::ToString($bytes,0,8) -ne '89-50-4E-47-0D-0A-1A-0A') {throw "Invalid PNG $name"}
        foreach($i in 16,20) {
          $size=([long]$bytes[$i] -shl 24) -bor ([long]$bytes[$i+1] -shl 16) -bor ([long]$bytes[$i+2] -shl 8) -bor $bytes[$i+3]
          if($size -lt 1 -or $size -gt 4096) {throw "PNG dimensions outside mesh limit for $name"}
        }
        Add-Type -AssemblyName System.Drawing
        $buffer=[IO.MemoryStream]::new($bytes,$false)
        try {
          $bitmap=[Drawing.Bitmap]::new($buffer)
          try {
            for($y=0;$y -lt $bitmap.Height;$y++){
              for($x=0;$x -lt $bitmap.Width;$x++){
                $alpha=$bitmap.GetPixel($x,$y).A
                if($alpha -ne 0 -and $alpha -ne 255) {throw "Mesh PNG requires binary alpha: $name"}
              }
            }
          } finally {$bitmap.Dispose()}
        } finally {$buffer.Dispose()}
      }
      $result[$name]=[Convert]::ToBase64String($bytes)
    } finally {$stream.Dispose()}
  }
  $result | ConvertTo-Json -Compress
} finally {$zip.Dispose()}
