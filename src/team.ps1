# The Team window. It draws the picture it is given and prints what was clicked.
param([string]$Data, [int]$Owner)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

# Its own place and icon in the taskbar, instead of being grouped with PowerShell.
Add-Type -Namespace TelAviv -Name Shell -MemberDefinition '[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);'
[TelAviv.Shell]::SetCurrentProcessExplicitAppUserModelID('TelAviv.Team') | Out-Null
# If Tel Aviv itself stops, this window must not stay behind looking alive.
$keeper = if ($Owner) { Get-Process -Id $Owner -ErrorAction SilentlyContinue } else { $null }
$watch = New-Object Windows.Threading.DispatcherTimer; $watch.Interval = [TimeSpan]::FromSeconds(1)
$watch.Add_Tick({ if ($keeper -and $keeper.HasExited) { $w.Close() } }); $watch.Start()
$ink = @{ bg = '#FF0C0C0F'; panel = '#FF131317'; line = '#FF26262D'; text = '#FFE9E7EF'; soft = '#FF9793A3'; dim = '#FF6B6876'; purple = '#FFB489FF'; green = '#FF86D6A5'; amber = '#FFE9BD6B'; red = '#FFF08D8D' }
$conv = New-Object Windows.Media.BrushConverter
$brush = @{}; foreach ($k in $ink.Keys) { $b = $conv.ConvertFromString($ink[$k]); $b.Freeze(); $brush[$k] = $b }
$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  xmlns:shell="clr-namespace:System.Windows.Shell;assembly=PresentationFramework"
  Title="Tel Aviv" Width="1000" Height="680" MinWidth="860" MinHeight="460" WindowStartupLocation="CenterScreen" WindowStyle="None"
  Background="BG" FontFamily="Cascadia Mono, Consolas" FontSize="13" Foreground="TEXT" UseLayoutRounding="True">
  <shell:WindowChrome.WindowChrome><shell:WindowChrome CaptionHeight="58" ResizeBorderThickness="6" CornerRadius="0" GlassFrameThickness="0,0,0,1"/></shell:WindowChrome.WindowChrome>
  <Window.Resources>
    <Style TargetType="Button">
      <Setter Property="Cursor" Value="Hand"/><Setter Property="Foreground" Value="SOFT"/><Setter Property="Background" Value="Transparent"/><Setter Property="Padding" Value="0"/><Setter Property="BorderBrush" Value="LINE"/><Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border Name="b" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="{TemplateBinding BorderThickness}" Padding="{TemplateBinding Padding}"><ContentPresenter VerticalAlignment="Center"/></Border>
        <ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Opacity" Value="0.72"/></Trigger><Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="PURPLE"/></Trigger><Trigger Property="IsEnabled" Value="False"><Setter TargetName="b" Property="Opacity" Value="0.4"/></Trigger></ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
    <Style TargetType="ScrollBar">
      <Setter Property="Width" Value="8"/><Setter Property="MinWidth" Value="8"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="ScrollBar">
        <Track Name="PART_Track" IsDirectionReversed="True"><Track.Thumb><Thumb><Thumb.Template><ControlTemplate TargetType="Thumb"><Border Background="#FF3A3944" Margin="2,0"/></ControlTemplate></Thumb.Template></Thumb></Track.Thumb></Track>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
  </Window.Resources>
  <Border BorderBrush="LINE" BorderThickness="1" Background="BG">
  <Grid>
    <Grid.RowDefinitions><RowDefinition Height="58"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <Border BorderBrush="LINE" BorderThickness="0,0,0,1">
      <DockPanel Margin="18,0,10,0" LastChildFill="False">
        <Viewbox Width="26" Height="26" Margin="0,0,14,0"><Canvas Width="40" Height="40"><Path Data="M20 2 36 29H4ZM20 38 4 11H36Z" Stroke="PURPLE" StrokeThickness="2.9" StrokeLineJoin="Round"/></Canvas></Viewbox>
        <Viewbox Height="21" VerticalAlignment="Center"><Canvas Width="62" Height="10">
          <Path Name="Word2" Canvas.Top="0.85" Fill="#FF8440DA"/>
          <Path Name="Word1"><Path.Fill><LinearGradientBrush StartPoint="0,0" EndPoint="0,1"><GradientStop Color="#FFFDF5FF" Offset="0"/><GradientStop Color="#FFE5CDFF" Offset="0.45"/><GradientStop Color="#FFBD81FF" Offset="1"/></LinearGradientBrush></Path.Fill></Path>
        </Canvas></Viewbox>
        <Rectangle Name="Cursor" Width="9" Height="19" Fill="PURPLE" Margin="8,0,0,0" VerticalAlignment="Center"/>
        <Button Name="Close" DockPanel.Dock="Right" Content="x" FontSize="15" Padding="12,8" shell:WindowChrome.IsHitTestVisibleInChrome="True" ToolTip="Close"/>
        <Button Name="Mini" DockPanel.Dock="Right" Content="_" FontSize="15" Padding="12,8" shell:WindowChrome.IsHitTestVisibleInChrome="True" ToolTip="Minimize"/>
        <TextBlock Name="Live" DockPanel.Dock="Right" VerticalAlignment="Center" Margin="0,0,16,0" Foreground="DIM"/>
        <Button Name="Rules" DockPanel.Dock="Right" VerticalAlignment="Center" Margin="0,0,18,0" Padding="10,4" shell:WindowChrome.IsHitTestVisibleInChrome="True"/>
        <Button Name="Game" DockPanel.Dock="Right" VerticalAlignment="Center" Margin="0,0,8,0" Padding="10,4" Visibility="Collapsed" shell:WindowChrome.IsHitTestVisibleInChrome="True"/>
        <Button Name="Project" DockPanel.Dock="Right" VerticalAlignment="Center" Margin="0,0,12,0" Foreground="TEXT" shell:WindowChrome.IsHitTestVisibleInChrome="True"/>
      </DockPanel>
    </Border>
    <StackPanel Grid.Row="1"><Border Name="TabBar" BorderBrush="LINE" BorderThickness="0,0,0,1" Visibility="Collapsed"><WrapPanel Name="Tabs" Margin="18,0,10,0"/></Border><Border Name="NeedBox" Background="PANEL" BorderBrush="LINE" BorderThickness="0,0,0,1"><ScrollViewer VerticalScrollBarVisibility="Auto" MaxHeight="236" Focusable="False"><StackPanel Name="Needs" Margin="18,14,14,14"/></ScrollViewer></Border></StackPanel>
    <Grid Grid.Row="2">
      <Grid.ColumnDefinitions><ColumnDefinition Width="9*"/><ColumnDefinition Width="1"/><ColumnDefinition Width="11*"/></Grid.ColumnDefinitions>
      <ScrollViewer VerticalScrollBarVisibility="Auto" Focusable="False"><StackPanel Name="Left" Margin="18,16,14,16"/></ScrollViewer>
      <Border Grid.Column="1" Background="LINE"/>
      <ScrollViewer Grid.Column="2" VerticalScrollBarVisibility="Auto" Focusable="False"><StackPanel Name="Feed" Margin="18,16,14,16"/></ScrollViewer>
    </Grid>
    <Border Grid.Row="3" BorderBrush="LINE" BorderThickness="0,1,0,0" Padding="18,9">
      <DockPanel><Button Name="Update" DockPanel.Dock="Right" Margin="16,0,0,0" Padding="10,3" Background="PURPLE" Foreground="BG" Visibility="Collapsed"/><Button Name="Step" DockPanel.Dock="Right" Margin="16,0,0,0" Padding="10,3" Visibility="Collapsed"/><TextBlock Name="Status" VerticalAlignment="Center" Foreground="DIM" TextTrimming="CharacterEllipsis"/></DockPanel>
    </Border>
  </Grid>
  </Border>
</Window>
'@
foreach ($k in 'bg', 'panel', 'line', 'text', 'soft', 'dim', 'purple') { $x = $x -creplace ('"' + $k.ToUpper() + '"'), ('"' + $ink[$k] + '"') }
$w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$x)))
$ui = @{}; foreach ($n in 'Word1', 'Word2', 'Cursor', 'Close', 'Mini', 'Live', 'Project', 'NeedBox', 'Needs', 'Left', 'Feed', 'Status', 'Rules', 'Game', 'Update', 'Step', 'TabBar', 'Tabs') { $ui[$n] = $w.FindName($n) }
$word = 'M0 0H8V2H5V9H3V2H0ZM9 0H16V2H11V3.5H15V5.5H11V7H16V9H9ZM17.5 0H19.5V7H24V9H17.5ZM28 9V2H29V1H30V0H34V1H35V2H36V9H34V6H30V9ZM30 4H34V2H30ZM37 0H39V5H40V7H42V5H43V0H45V5H44V7H43V8H42V9H40V8H39V7H38V5H37ZM46 0H52V2H50V7H52V9H46V7H48V2H46ZM53 0H55V5H56V7H58V5H59V0H61V5H60V7H59V8H58V9H56V8H55V7H54V5H53Z'
$ui.Word1.Data = [Windows.Media.Geometry]::Parse($word); $ui.Word2.Data = $ui.Word1.Data
$ico = Join-Path $PSScriptRoot 'star.ico'; if (Test-Path $ico) { $w.Icon = [Windows.Media.Imaging.BitmapFrame]::Create([Uri]$ico, 'None', 'OnLoad') }
$script:state = $null; $script:asking = 0; $script:tick = 0; $script:last = ''; $script:note = ''; $script:opened = @{}

function Tell($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush() }
function Line($parts, $margin = '0,0,0,0') {
  $t = New-Object Windows.Controls.TextBlock; $t.TextWrapping = 'Wrap'; $t.Margin = $margin; $t.LineHeight = 19
  foreach ($p in $parts) { $r = New-Object Windows.Documents.Run ([string]$p[0]); $r.Foreground = $brush[$p[1]]; if ($p[2]) { $r.FontWeight = 'SemiBold' }; $t.Inlines.Add($r) }
  return $t
}
function Head($text, $margin = '0,0,0,8') { Line @(, @($text.ToUpper(), 'purple', $true)) $margin }
function Link($text, $tag, $color = 'purple', $margin = '0') {
  $b = New-Object Windows.Controls.Button; $c = New-Object Windows.Controls.TextBlock; $c.Text = $text; $c.TextWrapping = 'Wrap'; $b.Content = $c
  $b.Foreground = $brush[$color]; $b.HorizontalAlignment = 'Left'; $b.Margin = $margin; $b.Tag = $tag
  $b.Add_Click({ param($s, $e) if ($s.Tag -is [hashtable]) { Tell $s.Tag } }); return $b
}
function Small($text, $tag, $main) {
  $b = Link $text $tag $(if ($main) { 'bg' } else { 'soft' }) '0,0,8,0'; $b.Padding = '12,4'; $b.BorderThickness = 1; $b.VerticalAlignment = 'Top'
  if ($main) { $b.Background = $brush.purple; $b.BorderBrush = $brush.purple; $b.FontWeight = 'SemiBold' }; return $b
}
function Copy-Words($text) { [Windows.Clipboard]::SetText($text) }
function Show-Needs {
  $ui.Needs.Children.Clear(); $list = @($script:state.needs | Where-Object { $_ })
  if ($list.Count -eq 0) { $ui.Needs.Children.Add((Line @(, @('nothing needs you right now', 'dim')))) | Out-Null; return }
  $ui.Needs.Children.Add((Head 'needs you' '0,0,0,2')) | Out-Null
  foreach ($n in $list) {
    $row = New-Object Windows.Controls.DockPanel; $row.Margin = '0,8,0,0'
    $go = New-Object Windows.Controls.StackPanel; $go.Orientation = 'Horizontal'; $go.Margin = if ($n.about) { '0,10,0,0' } else { '16,0,0,0' }; [Windows.Controls.DockPanel]::SetDock($go, $(if ($n.about) { 'Bottom' } else { 'Right' }))
    if ($n.kind -eq 'job') { $go.Children.Add((Small 'look at it' @{ type = 'show' } $true)) | Out-Null }
    elseif ($n.kind -eq 'approve' -or $n.kind -eq 'outside' -or $n.kind -eq 'lost') {
      if ($n.commit) { $go.Children.Add((Small 'see files' @{ type = 'open'; commit = $n.commit; ref = $n.ref; path = '' })) | Out-Null }
      if ($n.say) { $c = Small 'have my AI check it' $n.say; $c.ToolTip = 'Copies a message. Paste it to your Claude or Codex and it checks this for you'; $c.Add_Click({ param($s, $e) try { Copy-Words $s.Tag; $s.Content.Text = 'copied. paste it to your AI' } catch { $s.Content.Text = 'try again' } }); $go.Children.Add($c) | Out-Null }
      if ($n.kind -eq 'approve') { $go.Children.Add((Small 'say no' @{ type = 'answer'; key = $n.key; state = $n.state; yes = $false })) | Out-Null }
      else { $go.Children.Add((Small 'leave it' @{ type = 'hide'; key = $n.key })) | Out-Null }
      $yes = @{ type = 'answer'; key = $n.key; state = $n.state; yes = $true }
      if ($n.warn) { $b = Small 'read it first' $yes $true }
      elseif ($n.deletes) {
        # Deleting needs a second click, with the number in plain sight.
        $b = Small 'add it' $null $true; $b.Tag = @($yes, "deletes $($n.deletes). sure?")
        $b.Add_Click({ param($s, $e) if ($s.Content.Text -eq 'add it') { $s.Content.Text = $s.Tag[1] } else { Tell $s.Tag[0] } })
      } else { $b = Small $(if ($n.kind -eq 'approve') { 'add it' } else { 'put it back' }) $yes $true }
      $go.Children.Add($b) | Out-Null
    }
    else {
      if ($n.commit) { $go.Children.Add((Small 'see files' @{ type = 'open'; commit = $n.commit; ref = $n.ref; path = '' })) | Out-Null }
      if ($n.say) { $c = Small $(if ($n.kind -eq 'done') { 'have my AI bring it in' } else { 'have my AI fix it' }) $n.say $true; $c.ToolTip = 'Copies a message. Paste it to your Claude or Codex and it does this for you'
      $c.Add_Click({ param($s, $e) try { Copy-Words $s.Tag; $s.Content.Text = 'copied. paste it to your AI' } catch { $s.Content.Text = 'try again' } }); $go.Children.Add($c) | Out-Null }
      $go.Children.Add((Small 'hide' @{ type = 'hide'; key = $n.key })) | Out-Null
    }
    $row.Children.Add($go) | Out-Null
    $t = New-Object Windows.Controls.StackPanel; $tone = if ($n.kind -eq 'problem' -or $n.kind -eq 'outside' -or $n.kind -eq 'lost') { 'red' } else { 'text' }
    $t.Children.Add((Line @(@($n.text, $tone, $true), @(('  ' + (Ago $n.at)), 'dim')))) | Out-Null
    if ($n.about) { $t.Children.Add((Line @(@("$($n.who) says: ", 'dim'), @([string]$n.about, 'text')))) | Out-Null }
    if ($n.detail) { $d = [string]$n.detail; if ($d.Length -gt 180) { $d = $d.Substring(0, 177) + '...' }; $t.Children.Add((Line @(, @($d, $(if ($n.state -eq 'setup' -or $n.deletes) { 'amber' } else { 'soft' }))))) | Out-Null }
    if ($n.warn) { $t.Children.Add((Line @(, @([string]$n.warn, $(if ($n.loud) { 'red' } else { 'amber' }))))) | Out-Null }
    $row.Children.Add($t) | Out-Null; $ui.Needs.Children.Add($row) | Out-Null
  }
}
function Ago($iso) {
  if (-not $iso) { return '' }
  $m = [int]([DateTime]::UtcNow - ([DateTime]$iso).ToUniversalTime()).TotalMinutes
  if ($m -lt 1) { 'just now' } elseif ($m -lt 60) { "${m}m ago" } elseif ($m -lt 1440) { "$([int][Math]::Floor($m / 60))h ago" } else { "$([int][Math]::Floor($m / 1440))d ago" }
}
function Day($d) { $n = ([DateTime]::Now.Date - $d.Date).Days; if ($n -le 0) { 'today' } elseif ($n -eq 1) { 'yesterday' } else { $d.ToString('d MMM').ToLower() } }

# The owner's switch, for the project named beside it. Loosening it takes two clicks on the
# same project, tightening it takes one.
function Show-Rules {
  $ui.Status.Text = [string]$script:line; $ui.Status.Foreground = $brush.dim
  if (-not $script:state) { return }
  $r = $script:state.rules; $b = $ui.Rules; $b.IsEnabled = [bool]$r.mine; $b.Opacity = 1; $b.Foreground = $brush.soft; $b.BorderThickness = [int][bool]$r.mine
  if ($script:asking -and $script:askingFor -ne $script:state.repo) { $script:asking = 0 }
  if ($script:asking -gt $script:tick) {
    $b.Foreground = $brush.amber; $b.Content = 'sure? click again'
    $ui.Status.Text = "friends' finished work would go into $($script:state.repo) without asking you. big deletes still wait for you"; $ui.Status.Foreground = $brush.amber
  } elseif ($r.mine) {
    $b.Content = if ($r.automatic) { 'friends add freely' } else { 'friends ask me first' }
    $b.ToolTip = if ($r.automatic) { "Only for $($script:state.repo). Finished work goes in by itself. Click to have friends ask you first." } else { "Only for $($script:state.repo). Nothing friends make goes in until you click add it. Click to change." }
  } else { $b.Content = if ($r.automatic) { 'work goes in by itself' } else { "$($r.owners) OKs changes" }; $b.ToolTip = $null }
  # Building live needs nobody's OK, so this switch is then only about files.
  if ($r.live -and -not $script:asking) { $b.Content = if ($r.automatic) { 'files: add freely' } elseif ($r.mine) { 'files: ask me first' } else { "files: $($r.owners) OKs" } }
  # Roblox only: own copies, or everyone live in one game. Only the owner can switch it.
  $g = $ui.Game; $g.Visibility = if ($r.live -or ($r.mine -and $r.roblox)) { 'Visible' } else { 'Collapsed' }
  $g.Cursor = if ($r.mine) { 'Hand' } else { 'Arrow' }; $g.BorderThickness = [int][bool]$r.mine
  $g.Foreground = if ($r.live) { $brush.green } else { $brush.soft }; $g.Content = if ($r.live) { 'roblox: live' } else { 'roblox: own copies' }
  $g.ToolTip = if ($r.live -and $r.mine) { "Everyone builds in $($r.live.name) at the same time. Click to go back to own copies." } elseif ($r.live) { "Everyone builds in $($r.live.name) at the same time. Open it in Roblox Studio." } else { 'Everyone builds in their own copy, and nobody touches your real game. To build live together instead, open a game made for that in Studio, then click.' }
}
$ui.Game.Add_Click({ if ($script:state -and $script:state.rules.mine) { Tell @{ type = 'live'; repo = $script:state.repo; live = -not $script:state.rules.live } } })
$ui.Step.Add_Click({ param($s, $e) Tell @{ type = 'step'; repo = $script:state.repo; on = [bool]$s.Tag } })
$ui.Rules.Add_Click({
  if (-not $script:state) { return }
  $repo = $script:state.repo
  if ($script:state.rules.automatic) { Tell @{ type = 'rules'; repo = $repo; automatic = $false } }
  elseif ($script:asking -gt $script:tick -and $script:askingFor -eq $repo) { $script:asking = 0; Tell @{ type = 'rules'; repo = $repo; automatic = $true }; Show-Rules }
  else { $script:asking = $script:tick + 12; $script:askingFor = $repo; Show-Rules }
})
function Draw {
  $s = $script:state
  $ui.Left.Children.Clear(); $ui.Feed.Children.Clear()
  $ui.Project.Content = ($s.repo -split '/')[-1]; $ui.Project.IsEnabled = $false; $ui.Project.Opacity = 1
  Show-Needs
  $ui.Left.Children.Add((Head 'team')) | Out-Null
  foreach ($p in @($s.people)) {
    $mark = if ($p.online) { @(([string][char]0x25CF + ' '), 'green') } else { @(([string][char]0x25CB + ' '), 'dim') }
    $has = @($p.has | Where-Object { $_ } | ForEach-Object { if ($_ -eq 'codex') { 'Codex' } else { 'Claude' } }) -join ' and '
    $runs = @($p.can | Where-Object { $_ })
    if ($runs.Count -eq 1 -and @($p.has).Count -gt 1) { $has += $(if ($runs[0] -eq 'codex') { '. jobs go to Codex' } else { '. jobs go to Claude' }) }
    $side = if (-not $p.set_up) { "  hasn't installed Tel Aviv yet" } elseif (-not $p.online) { '  away, last here ' + (Ago $p.seen) } elseif ($has) { '  has ' + $has } else { '' }
    $ui.Left.Children.Add((Line @($mark, @($p.name, 'text', $true), @($side, 'dim')) '0,6,0,0')) | Out-Null
    foreach ($c in @($p.working)) {
      $l = Line @(@('working on ', 'dim'), @($c.title, 'text'), @(('  ' + (Ago $c.at)), 'dim')) '16,1,0,0'; $l.ToolTip = 'Changes: ' + (@($c.areas) -join ', '); $ui.Left.Children.Add($l) | Out-Null
    }
    $ch = @($p.changing | Where-Object { $_ })
    if ($ch.Count) { $l = Line @(, @($(if ($ch.Count -eq 1) { 'changing 1 file' } else { "changing $($ch.Count) files" }), 'soft')) '16,1,0,0'; $l.ToolTip = ($ch | Select-Object -First 20) -join "`n"; $ui.Left.Children.Add($l) | Out-Null
      $spots = @($p.places | Where-Object { $_ })
      foreach ($q in ($spots | Select-Object -First 4)) { $l = Line @(@($q.at, 'text'), @(('  ' + $q.what), 'dim')) '32,1,0,0'; $ui.Left.Children.Add($l) | Out-Null }
      if ($spots.Count -gt 4) { $ui.Left.Children.Add((Line @(, @("and $($spots.Count - 4) more $(if ($spots.Count -eq 5) { 'place' } else { 'places' })", 'dim')) '32,1,0,0')) | Out-Null }
      if ($p.last) { $ui.Left.Children.Add((Line @(@('last touched ', 'dim'), @($p.last.file, $(if ($p.last.now) { 'green' } else { 'soft' })), @(('  ' + (Ago $p.last.at)), 'dim')) '32,1,0,0')) | Out-Null }
    }
    if ($p.done) { $ui.Left.Children.Add((Line @(@('finished ', 'dim'), @($p.done.title, 'soft'), @(('  ' + (Ago $p.done.at)), 'dim')) '16,1,0,0')) | Out-Null }
    if (@($p.working).Count -eq 0 -and -not $ch.Count -and -not $p.done -and $p.set_up) { $ui.Left.Children.Add((Line @(, @('not working on anything right now', 'dim')) '16,1,0,0')) | Out-Null }
  }
  $ui.Left.Children.Add((Head 'jobs' '0,24,0,4')) | Out-Null
  # Jobs waiting for this person are already at the top.
  $jobs = @($s.jobs | Where-Object { $_ -and -not ($_.mine -and $_.state -ne 'running') })
  if ($jobs.Count -eq 0) { $ui.Left.Children.Add((Line @(, @('no jobs running or waiting on someone', 'dim')) '0,4,0,0')) | Out-Null }
  foreach ($j in $jobs) {
    $words = switch ($j.state) { 'running' { @("$($j.where) is working on ", 'green') } 'approval' { @("waiting for $($j.to) to OK: ", 'purple') } 'setup' { @("can't start yet on $($j.where): ", 'amber') } default { @("waiting for $($j.to) to click run: ", 'purple') } }
    $ui.Left.Children.Add((Line @($words, @($j.title, 'text'), @(('  ' + (Ago $j.at)), 'dim')) '0,4,0,0')) | Out-Null
    if ($j.missing) { $ui.Left.Children.Add((Line @(, @(('missing there: ' + $j.missing), 'soft')) '16,0,0,0')) | Out-Null }
    if ($j.now) { $ui.Left.Children.Add((Line @(@('> ', 'purple'), @($j.now, 'soft')) '16,0,0,0')) | Out-Null }
  }
  $ui.Feed.Children.Add((Head 'latest')) | Out-Null
  if (@($s.feed).Count -eq 0) { $ui.Feed.Children.Add((Line @(, @('nothing yet. it fills up as people start, share and send work.', 'dim')))) | Out-Null }
  $day = ''
  foreach ($f in @($s.feed)) {
    $d = ([DateTime]$f.at).ToLocalTime(); $n = Day $d
    if ($n -ne $day) { $gap = if ($day) { '0,14,0,2' } else { '0,0,0,2' }; $day = $n; $ui.Feed.Children.Add((Line @(, @($n, 'dim')) $gap)) | Out-Null }
    $tone = if ($f.bad) { 'red' } else { 'text' }
    $ui.Feed.Children.Add((Line @(@(($d.ToString('HH:mm') + '  '), 'dim'), @(($f.who + ' '), 'purple'), @($f.text, $tone)) '0,3,0,0')) | Out-Null
    if ($f.detail) { $ui.Feed.Children.Add((Line @(, @($f.detail, 'soft')) '54,0,0,0')) | Out-Null }
    $files = @($f.files)
    if ($f.commit -and $files.Count) {
      $id = [string]$f.commit + $f.text; $isOpen = [bool]$script:opened[$id]
      $b = Link $(if ($isOpen) { 'hide files' } elseif ($files.Count -eq 1) { 'see 1 file' } else { "see $($files.Count) files" }) $id 'soft' '54,0,0,0'
      $b.Add_Click({ param($s, $e) $script:opened[$s.Tag] = -not $script:opened[$s.Tag]; Draw }); $ui.Feed.Children.Add($b) | Out-Null
      if ($isOpen) {
        foreach ($q in ($files | Select-Object -First 12)) { $ui.Feed.Children.Add((Link ('+ ' + $q) @{ type = 'open'; commit = $f.commit; ref = $f.ref; path = $q } 'soft' '70,0,0,0')) | Out-Null }
        if ($files.Count -gt 12) { $ui.Feed.Children.Add((Link ("+ $($files.Count - 12) more, open the folder") @{ type = 'open'; commit = $f.commit; ref = $f.ref; path = '' } 'dim' '70,0,0,0')) | Out-Null }
      }
    }
  }
}
$ui.Close.Add_Click({ $w.Close() }); $ui.Mini.Add_Click({ $w.WindowState = 'Minimized' })
$ui.Update.Add_Click({ Tell @{ type = 'update'; commit = [string]$ui.Update.Tag } })

# Before there's a project, the window says how to get one.
function Show-Start {
  $script:state = $null; $ui.Needs.Children.Clear(); $ui.Left.Children.Clear(); $ui.Feed.Children.Clear()
  $ui.Project.Content = ''; $ui.Rules.Content = ''; $ui.Rules.BorderThickness = 0; $ui.Rules.IsEnabled = $false; $ui.Game.Visibility = 'Collapsed'
  $ui.Needs.Children.Add((Head 'start here' '0,0,0,2')) | Out-Null
  $ui.Needs.Children.Add((Line @(, @("Tel Aviv is on. there's no project in it yet, so pick one of these.", 'soft')) '0,4,0,0')) | Out-Null
  foreach ($x in @(@("It's your project", "Open your Claude or Codex in the project's folder and say this, with your friend's GitHub name:", 'Share this project with GITHUB_NAME on Tel Aviv'), @('A friend invited you', 'Say this to your Claude or Codex:', 'Connect me to Tel Aviv'))) {
    $row = New-Object Windows.Controls.DockPanel; $row.Margin = '0,14,0,0'
    $c = Small 'copy' $x[2] $true; $c.Margin = '16,0,0,0'; [Windows.Controls.DockPanel]::SetDock($c, 'Right')
    $c.Add_Click({ param($s, $e) try { Copy-Words $s.Tag; $s.Content.Text = 'copied' } catch { $s.Content.Text = 'try again' } }); $row.Children.Add($c) | Out-Null
    $t = New-Object Windows.Controls.StackPanel; $t.Children.Add((Line @(, @($x[0], 'text', $true)))) | Out-Null; $t.Children.Add((Line @(, @($x[1], 'soft')))) | Out-Null; $t.Children.Add((Line @(, @($x[2], 'purple')))) | Out-Null
    $row.Children.Add($t) | Out-Null; $ui.Needs.Children.Add($row) | Out-Null
  }
  $ui.Needs.Children.Add((Line @(, @("they don't know what Tel Aviv is? restart Claude and Codex once.", 'dim')) '0,14,0,0')) | Out-Null
  $ui.Left.Children.Add((Head 'team')) | Out-Null; $ui.Left.Children.Add((Line @(, @('you and your friends show up here', 'dim')) '0,4,0,0')) | Out-Null
  $ui.Left.Children.Add((Head 'jobs' '0,24,0,4')) | Out-Null; $ui.Left.Children.Add((Line @(, @('work you send each other shows up here', 'dim')) '0,4,0,0')) | Out-Null
  $ui.Feed.Children.Add((Head 'latest')) | Out-Null; $ui.Feed.Children.Add((Line @(, @('everything the team does shows up here', 'dim')) '0,4,0,0')) | Out-Null
}
# One tab per project, with how many things need this person in each.
function Show-Tabs($tabs) {
  $tabs = @($tabs | Where-Object { $_ }); $key = $tabs | ConvertTo-Json -Compress
  if ($key -eq $script:tabs) { return }; $script:tabs = $key
  $ui.Tabs.Children.Clear(); $ui.TabBar.Visibility = if ($tabs.Count -gt 1) { 'Visible' } else { 'Collapsed' }
  if ($tabs.Count -lt 2) { return }
  foreach ($x in $tabs) {
    $b = New-Object Windows.Controls.Button; $b.Padding = '0,9,0,7'; $b.Margin = '0,0,26,0'; $b.BorderThickness = '0,0,0,2'; $b.ToolTip = $x.repo
    $b.BorderBrush = if ($x.on) { $brush.purple } else { [Windows.Media.Brushes]::Transparent }
    $b.Content = Line @(@($x.name, $(if ($x.on) { 'text' } else { 'soft' }), [bool]$x.on), @($(if ($x.needs) { "  $($x.needs)" } else { '' }), 'amber', $true))
    $b.Tag = @{ type = 'project'; repo = $x.repo }; $b.Add_Click({ param($s, $e) Tell $s.Tag }); [Windows.Automation.AutomationProperties]::SetName($b, $x.name); $ui.Tabs.Children.Add($b) | Out-Null
  }
}
function Update {
  try { $raw = [IO.File]::ReadAllText($Data, [Text.Encoding]::UTF8) } catch { return }
  if ($raw -eq $script:last) { return }
  $script:last = $raw
  $d = $raw | ConvertFrom-Json
  if ($d.data) {
    $same = $script:state -and (($d.data | ConvertTo-Json -Depth 8 -Compress) -eq ($script:state | ConvertTo-Json -Depth 8 -Compress))
    $script:state = $d.data
    if (-not $same) { Draw }; $script:start = $false
  } elseif ($d.empty -and -not $script:start) { $script:start = $true; Show-Start }
  Show-Tabs $d.tabs
  $ui.Live.Text = if ($d.problem) { if ($d.problem -like "Can't reach GitHub*") { 'offline' } else { 'problem' } } elseif ($d.data) { 'up to date' } elseif ($d.empty) { 'on' } else { 'loading' }
  $ui.Live.Foreground = if ($d.problem) { $brush.amber } elseif ($d.data -or $d.empty) { $brush.green } else { $brush.dim }
  $script:line = if ($d.problem) { [string]$d.problem } elseif ($d.status) { [string]$d.status } else { 'updates by itself' }
  Show-Rules
  $on = $d.data.step
  $ui.Step.Visibility = if ($on -is [bool]) { 'Visible' } else { 'Collapsed' }
  if ($on -is [bool]) { $ui.Step.Content = if ($on) { 'my work: sent by itself' } else { 'my work: sent when I say' }; $ui.Step.Tag = -not $on; $ui.Step.ToolTip = if ($on) { 'What you finish goes to the team by itself, and work you let in lands in your folder. Click to switch it off.' } else { 'Click to send what you finish to the team by itself, and get work you let in straight in your folder.' } }
  $ui.Update.Visibility = if ($d.update) { 'Visible' } else { 'Collapsed' }
  if ($d.update) { $ui.Update.Content = 'new version ready. update'; $ui.Update.Tag = $d.update.commit; $ui.Update.ToolTip = "What's new:`n" + (@($d.update.news) -join "`n") }
  if ($d.note -and $d.note.id -ne $script:note) {
    $script:note = $d.note.id
    if ($d.note.kind -eq 'front') { if ($w.WindowState -eq 'Minimized') { $w.WindowState = 'Normal' }; $w.Activate() | Out-Null }
  }
}
$timer = New-Object Windows.Threading.DispatcherTimer; $timer.Interval = [TimeSpan]::FromMilliseconds(600); $script:tick = 0
$timer.Add_Tick({ $script:tick++; $ui.Cursor.Opacity = if ($script:tick % 2) { 0 } else { 1 }; Update; if ($script:asking -and $script:asking -le $script:tick) { $script:asking = 0; Show-Rules }; if ($script:tick % 100 -eq 0 -and $script:state) { Draw } })
$timer.Start(); Update
$w.ShowDialog() | Out-Null
