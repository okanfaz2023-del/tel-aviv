# The one-tap window. It only shows text it is given and prints which button was pressed.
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
$d = [IO.File]::ReadAllText($Data, [Text.Encoding]::UTF8) | ConvertFrom-Json
# Same colours, lettering, star and title as the Team window.
$ink = @{ bg = '#FF0C0C0F'; panel = '#FF131317'; line = '#FF26262D'; text = '#FFE9E7EF'; soft = '#FF9793A3'; dim = '#FF6B6876'; purple = '#FFB489FF'; green = '#FF86D6A5'; amber = '#FFE9BD6B'; red = '#FFF08D8D' }
$conv = New-Object Windows.Media.BrushConverter
$x = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="Tel Aviv" Width="470" SizeToContent="Height" WindowStyle="None" ResizeMode="NoResize" AllowsTransparency="True"
  Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="True" WindowStartupLocation="Manual"
  FontFamily="Cascadia Mono, Consolas" FontSize="13" Foreground="TEXT" UseLayoutRounding="True">
  <Window.Resources>
    <Style TargetType="Button">
      <Setter Property="Cursor" Value="Hand"/><Setter Property="Foreground" Value="SOFT"/><Setter Property="Background" Value="Transparent"/><Setter Property="Padding" Value="0"/><Setter Property="BorderBrush" Value="LINE"/><Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border Name="b" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="{TemplateBinding BorderThickness}" Padding="{TemplateBinding Padding}"><ContentPresenter VerticalAlignment="Center"/></Border>
        <ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="b" Property="Opacity" Value="0.72"/></Trigger><Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="PURPLE"/></Trigger><Trigger Property="IsEnabled" Value="False"><Setter TargetName="b" Property="Opacity" Value="0.4"/></Trigger></ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
    <Style TargetType="TextBox">
      <Setter Property="Background" Value="BG"/><Setter Property="Foreground" Value="TEXT"/><Setter Property="CaretBrush" Value="PURPLE"/><Setter Property="SelectionBrush" Value="PURPLE"/><Setter Property="BorderBrush" Value="LINE"/><Setter Property="BorderThickness" Value="1"/><Setter Property="Padding" Value="8,6"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="TextBox">
        <Border Name="b" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="{TemplateBinding BorderThickness}"><ScrollViewer x:Name="PART_ContentHost"/></Border>
        <ControlTemplate.Triggers><Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="b" Property="BorderBrush" Value="PURPLE"/></Trigger></ControlTemplate.Triggers>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
    <Style TargetType="ScrollBar">
      <Setter Property="Width" Value="8"/><Setter Property="MinWidth" Value="8"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="ScrollBar">
        <Track Name="PART_Track" IsDirectionReversed="True"><Track.Thumb><Thumb><Thumb.Template><ControlTemplate TargetType="Thumb"><Border Background="#FF3A3944" Margin="2,0"/></ControlTemplate></Thumb.Template></Thumb></Track.Thumb></Track>
      </ControlTemplate></Setter.Value></Setter>
    </Style>
  </Window.Resources>
  <Border Background="BG" BorderBrush="LINE" BorderThickness="1" Margin="10">
    <StackPanel>
      <Border BorderBrush="LINE" BorderThickness="0,0,0,1">
        <DockPanel Height="40" Margin="16,0,6,0" LastChildFill="False">
          <Viewbox Width="18" Height="18" Margin="0,0,10,0"><Canvas Width="40" Height="40"><Path Data="M20 2 36 29H4ZM20 38 4 11H36Z" Stroke="PURPLE" StrokeThickness="2.9" StrokeLineJoin="Round"/></Canvas></Viewbox>
          <Viewbox Height="14" VerticalAlignment="Center"><Canvas Width="62" Height="10">
          <Path Name="Word2" Canvas.Top="0.85" Fill="#FF8440DA"/>
          <Path Name="Word1"><Path.Fill><LinearGradientBrush StartPoint="0,0" EndPoint="0,1"><GradientStop Color="#FFFDF5FF" Offset="0"/><GradientStop Color="#FFE5CDFF" Offset="0.45"/><GradientStop Color="#FFBD81FF" Offset="1"/></LinearGradientBrush></Path.Fill></Path>
        </Canvas></Viewbox>
          <Rectangle Width="6" Height="13" Fill="PURPLE" Margin="6,0,0,0" VerticalAlignment="Center"/>
          <Button Name="Close" DockPanel.Dock="Right" Content="x" FontSize="15" Padding="12,6" ToolTip="Decide later"/>
        </DockPanel>
      </Border>
      <StackPanel Margin="16,14,16,8">
        <TextBlock Name="From" Foreground="PURPLE" TextWrapping="Wrap"/>
        <TextBlock Name="Head" Foreground="TEXT" FontSize="16" FontWeight="SemiBold" TextWrapping="Wrap" Margin="0,5,0,0"/>
        <TextBlock Name="Body" Foreground="SOFT" TextWrapping="Wrap" LineHeight="19" Margin="0,8,0,0" MaxHeight="190" TextTrimming="CharacterEllipsis"/>
        <TextBlock Name="Uses" Foreground="DIM" TextWrapping="Wrap" LineHeight="19" Margin="0,8,0,0"/>
        <TextBlock Name="Warn" Foreground="AMBER" TextWrapping="Wrap" LineHeight="19" Margin="0,8,0,0"/>
        <TextBox Name="Full" Visibility="Collapsed" IsReadOnly="True" TextWrapping="Wrap" MaxHeight="320" VerticalScrollBarVisibility="Auto" Background="PANEL" Foreground="SOFT" FontSize="12" Margin="0,12,0,0"/>
        <WrapPanel Name="Buttons" Margin="0,16,0,0"/>
      </StackPanel>
    </StackPanel>
  </Border>
</Window>
'@
foreach ($k in $ink.Keys) { $x = $x -creplace ('"' + $k.ToUpper() + '"'), ('"' + $ink[$k] + '"') }
$w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$x)))
$word = 'M0 0H8V2H5V9H3V2H0ZM9 0H16V2H11V3.5H15V5.5H11V7H16V9H9ZM17.5 0H19.5V7H24V9H17.5ZM28 9V2H29V1H30V0H34V1H35V2H36V9H34V6H30V9ZM30 4H34V2H30ZM37 0H39V5H40V7H42V5H43V0H45V5H44V7H43V8H42V9H40V8H39V7H38V5H37ZM46 0H52V2H50V7H52V9H46V7H48V2H46ZM53 0H55V5H56V7H58V5H59V0H61V5H60V7H59V8H58V9H56V8H55V7H54V5H53Z'
foreach ($n in 'Word1', 'Word2') { $w.FindName($n).Data = [Windows.Media.Geometry]::Parse($word) }
$ico = Join-Path $PSScriptRoot 'star.ico'; if (Test-Path $ico) { $w.Icon = [Windows.Media.Imaging.BitmapFrame]::Create([Uri]$ico, 'None', 'OnLoad') }
$get = { param($n) $w.FindName($n) }
function Set-Text($name, $value) { $t = & $get $name; if ($value) { $t.Text = [string]$value } else { $t.Visibility = 'Collapsed' } }
Set-Text 'From' $d.from; Set-Text 'Head' $d.title; Set-Text 'Body' $d.body; Set-Text 'Uses' $d.uses; Set-Text 'Warn' $d.warn
if ($d.loud) { $q = & $get 'Warn'; $q.Foreground = $conv.ConvertFromString($ink.red); $q.FontWeight = 'SemiBold' }
$see = if ($d.read) { [string]$d.read } else { 'See full job' }
$script:answer = 'later'
function Add-Button($text, $value, $main) {
  $b = New-Object Windows.Controls.Button
  $b.Content = $text.ToLower(); $b.Tag = $value; $b.Margin = '0,0,8,8'; $b.Padding = '16,7'
  [Windows.Automation.AutomationProperties]::SetName($b, $text)
  if ($main) { $b.Background = $conv.ConvertFromString($ink.purple); $b.Foreground = $conv.ConvertFromString($ink.bg); $b.FontWeight = 'SemiBold' }
  else { $b.BorderThickness = 1 }
  $b.Add_Click({
    param($s, $e)
    if ($s.Tag -eq 'full') {
      $f = $w.FindName('Full')
      if ($f.Visibility -eq 'Visible') { $f.Visibility = 'Collapsed'; $s.Content = $see.ToLower() } else { $f.Visibility = 'Visible'; $s.Content = 'hide' }
      return
    }
    $script:answer = $s.Tag; $w.Close()
  })
  (& $get 'Buttons').Children.Add($b) | Out-Null
}
foreach ($b in $d.buttons) { Add-Button $b.text $b.value $b.main }
if ($d.full) { (& $get 'Full').Text = [string]$d.full; Add-Button $see 'full' $false }
(& $get 'Close').Add_Click({ $script:answer = 'later'; $w.Close() })
$corner = { $a = [Windows.SystemParameters]::WorkArea; $w.Left = $a.Right - $w.ActualWidth - 6 - 26 * [int]$d.slot; $w.Top = $a.Bottom - $w.ActualHeight - 6 - 46 * [int]$d.slot }
$w.Add_Loaded($corner); $w.Add_SizeChanged($corner)
if ($d.live) {
  $timer = New-Object Windows.Threading.DispatcherTimer
  $timer.Interval = [TimeSpan]::FromSeconds(1)
  $timer.Add_Tick({
    try { $s = [IO.File]::ReadAllText($d.live, [Text.Encoding]::UTF8) } catch { return }
    if ($s -eq '#done') { $script:answer = 'done'; $w.Close() } elseif ($s) { $t = $w.FindName('Body'); $t.Visibility = 'Visible'; $t.Text = $s }
  })
  $timer.Start()
}
$w.ShowDialog() | Out-Null
[Console]::Out.Write($script:answer)
