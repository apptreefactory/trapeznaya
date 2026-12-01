$ErrorActionPreference = 'Stop'
$runners = Get-ChildItem -LiteralPath $PSScriptRoot -Filter 'run-*.ps1' -File |
    Where-Object { $_.Name -ne 'run-all.ps1' } | Sort-Object Name

$allPassed = $true
foreach ($runner in $runners) {
    & powershell -NoProfile -ExecutionPolicy Bypass -File $runner.FullName
    $code = $LASTEXITCODE
    if ($code -eq 0) {
        Write-Output "ПРОШЛО: $($runner.Name) (код $code)"
    } else {
        Write-Output "ПРОВАЛ: $($runner.Name) (код $code)"
        $allPassed = $false
    }
}

if (!$allPassed) { exit 1 }
exit 0
