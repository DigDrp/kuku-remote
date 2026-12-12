param([Parameter(Mandatory)][string]$Repo)

$ErrorActionPreference = 'Stop'
$manifest = Join-Path $PSScriptRoot 'tests.manifest'
Push-Location -LiteralPath $Repo
try {
    cargo test --locked -p kuku-remote --lib cross_platform_h264_tests
    if ($LASTEXITCODE -ne 0) { throw 'Video tests failed.' }

    # Tauri links its application manifest only into bin targets. The Windows
    # lib test harness also imports Common Controls v6, but needs no elevation.
    $messages = cargo rustc --locked --profile test -p kuku-remote-app --lib `
        --message-format=json-render-diagnostics -- `
        -C link-arg=/MANIFEST:EMBED -C "link-arg=/MANIFESTINPUT:$manifest"
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the Windows test harness.' }
    $test = $messages | ForEach-Object { ConvertFrom-Json -InputObject $_ } |
        Where-Object { $_.executable -and $_.target.name -eq 'kuku_remote_app_lib' } |
        Select-Object -Last 1 -ExpandProperty executable
    if (!$test) { throw 'Missing Windows test executable.' }
    & $test d3d11_ scaled_cursor_draw bgra_u32_swizzle
    if ($LASTEXITCODE -ne 0) { throw 'Windows pixel tests failed.' }
} finally {
    Pop-Location
}
