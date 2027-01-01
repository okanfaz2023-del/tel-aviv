# Draws the Tel Aviv icon: a black rounded tile with the Star of David.
param([string]$Out = (Join-Path $PSScriptRoot '..\src\star.ico'), [string]$Sheet)
Add-Type -AssemblyName PresentationCore, WindowsBase
$c = New-Object Windows.Media.BrushConverter
function Draw-Icon($n) {
  $v = New-Object Windows.Media.DrawingVisual; $g = $v.RenderOpen()
  $small = $n -le 24; $r = $n * 0.22
  $edge = if ($n -ge 48) { New-Object Windows.Media.Pen $c.ConvertFromString('#FF2C2B35'), ($n / 128) } else { $null }
  $in = if ($edge) { $n / 256 } else { 0 }
  $g.DrawRoundedRectangle($c.ConvertFromString('#FF0A0A0C'), $edge, (New-Object Windows.Rect $in, $in, ($n - 2 * $in), ($n - 2 * $in)), $r, $r)
  $size = $n * $(if ($small) { 0.37 } else { 0.335 })
  $pen = New-Object Windows.Media.Pen $c.ConvertFromString('#FFB489FF'), ($n * $(if ($small) { 0.088 } elseif ($n -le 48) { 0.066 } else { 0.054 }))
  $pen.LineJoin = 'Miter'
  foreach ($turn in -90, 90) {
    $p = foreach ($k in 0, 120, 240) { $a = ($turn + $k) * [Math]::PI / 180; New-Object Windows.Point ($n / 2 + $size * [Math]::Cos($a)), ($n / 2 + $size * [Math]::Sin($a)) }
    $s = New-Object Windows.Media.StreamGeometry; $o = $s.Open(); $o.BeginFigure($p[0], $false, $true); $o.LineTo($p[1], $true, $true); $o.LineTo($p[2], $true, $true); $o.Close()
    $g.DrawGeometry($null, $pen, $s)
  }
  $g.Close()
  $b = New-Object Windows.Media.Imaging.RenderTargetBitmap $n, $n, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32); $b.Render($v); return $b
}
function Get-Png($b) { $e = New-Object Windows.Media.Imaging.PngBitmapEncoder; $e.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($b)); $m = New-Object IO.MemoryStream; $e.Save($m); return , $m.ToArray() }
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256
$pngs = foreach ($n in $sizes) { , (Get-Png (Draw-Icon $n)) }
$m = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $m
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count); $at = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $b = [byte]($sizes[$i] % 256); $w.Write($b); $w.Write($b); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$at); $at += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write([byte[]]$p) }
[IO.File]::WriteAllBytes($Out, $m.ToArray())
if ($Sheet) {
  $v = New-Object Windows.Media.DrawingVisual; $g = $v.RenderOpen(); $x = 20
  $g.DrawRectangle($c.ConvertFromString('#FF6F7F95'), $null, (New-Object Windows.Rect 0, 0, 640, 300))
  foreach ($n in 256, 128, 48, 32, 24, 16) { $g.DrawImage((Draw-Icon $n), (New-Object Windows.Rect $x, 22, $n, $n)); $x += $n + 20 }
  $g.Close(); $b = New-Object Windows.Media.Imaging.RenderTargetBitmap 640, 300, 96, 96, ([Windows.Media.PixelFormats]::Pbgra32); $b.Render($v); [IO.File]::WriteAllBytes($Sheet, (Get-Png $b))
}
