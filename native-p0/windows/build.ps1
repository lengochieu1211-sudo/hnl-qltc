param([string]$Dotnet = "dotnet", [string]$Fixture, [switch]$Publish)
$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
  $test = @("run", "--project", "Tests/Hnl.Native.Tests.csproj", "-c", "Release")
  if ($Fixture) { $test += @("--", $Fixture) }
  & $Dotnet @test
  if ($LASTEXITCODE -ne 0) { throw "Headless SQLite regression failed." }
  & $Dotnet build "Windows/Hnl.Native.Windows.csproj" -c Release
  if ($LASTEXITCODE -ne 0) { throw "WinForms build failed." }
  if ($Publish) {
    & $Dotnet publish "Windows/Hnl.Native.Windows.csproj" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -o "artifacts/win-x64"
    if ($LASTEXITCODE -ne 0) { throw "WinForms self-contained publish failed." }
    Get-FileHash "artifacts/win-x64/HNL-QLTC-Native-Windows-P0.exe" -Algorithm SHA256
  }
} finally { Pop-Location }
