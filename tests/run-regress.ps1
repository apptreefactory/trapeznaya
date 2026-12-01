$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$utf8 = [Text.UTF8Encoding]::new($false)
$fixturesDir = Join-Path $PSScriptRoot 'fixtures'
$names = 'small', 'large', 'rooms', 'gas', 'brief', 'v1', 'edge', 'expected'

function Invoke-RegressionPage {
    $dir = Join-Path $fixturesDir ('.regress-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $dir
    try {
        $payload = @{}
        foreach ($name in $names) {
            $payload[$name] = [IO.File]::ReadAllText((Join-Path $fixturesDir "$name.json"), $utf8)
        }
        $payloadJson = ConvertTo-Json -InputObject $payload -Compress
        $data = [Convert]::ToBase64String($utf8.GetBytes($payloadJson))
        $checks = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'regress.js'), $utf8)
        $html = [IO.File]::ReadAllText((Join-Path $root 'index.html'), $utf8)
        $bodyEnd = $html.LastIndexOf('</body>', [StringComparison]::OrdinalIgnoreCase)
        if ($bodyEnd -lt 0) { throw 'В index.html не найден закрывающий тег body.' }
        $script = "<script>window.__REGRESS_DATA='$data';" + [Environment]::NewLine +
            $checks + [Environment]::NewLine + '</script>'
        $pagePath = Join-Path $dir 'regress.html'
        [IO.File]::WriteAllText($pagePath, $html.Insert($bodyEnd, $script), $utf8)

        $uri = [uri]::new($pagePath).AbsoluteUri
        # Edge в этом окружении даёт область просмотра на 34 px уже ширины окна.
        $edgeWidth = 1474
        foreach ($noSandbox in @($false, $true)) {
            $profile = Join-Path $dir ('profile-' + [int]$noSandbox)
            $edgeArgs = @(
                '--headless=new', '--disable-gpu', ('--user-data-dir="{0}"' -f $profile),
                '--virtual-time-budget=30000', '--dump-dom', '--no-first-run', "--window-size=$edgeWidth,900",
                '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync',
                '--host-resolver-rules="MAP * ~NOTFOUND"'
            )
            if ($noSandbox) { $edgeArgs += '--no-sandbox' }
            $edgeArgs += ('"{0}"' -f $uri)
            $browser = [Diagnostics.Process]::new()
            $browser.StartInfo.FileName = $edge
            $browser.StartInfo.Arguments = $edgeArgs -join ' '
            $browser.StartInfo.UseShellExecute = $false
            $browser.StartInfo.CreateNoWindow = $true
            $browser.StartInfo.RedirectStandardOutput = $true
            $browser.StartInfo.RedirectStandardError = $true
            $browser.StartInfo.StandardOutputEncoding = $utf8
            $browser.StartInfo.StandardErrorEncoding = $utf8
            try {
                $null = $browser.Start()
                $stdout = $browser.StandardOutput.ReadToEndAsync()
                $stderr = $browser.StandardError.ReadToEndAsync()
                $streams = [Threading.Tasks.Task[]]@($stdout, $stderr)
                if (![Threading.Tasks.Task]::WaitAll($streams, 50000) -or !$browser.WaitForExit(5000)) {
                    if (!$browser.HasExited) { $browser.Kill() }
                    $problem = 'Edge превысил время ожидания'
                    continue
                }
                $dom = $stdout.Result
                $edgeExit = $browser.ExitCode
                $errorLine = ($stderr.Result -split '\r?\n')[0]
            }
            finally { $browser.Dispose() }
            $match = [regex]::Match($dom, '(?s)<pre\s+id="test-results"[^>]*>(.*?)</pre>')
            if ($edgeExit -eq 0 -and $match.Success) {
                $output = [Net.WebUtility]::HtmlDecode($match.Groups[1].Value) | ConvertFrom-Json
                if ($output.fatal) { throw $output.fatal }
                return $output
            }
            $problem = "код Edge $($edgeExit), нет результатов в DOM. $errorLine"
        }
        throw "index.html — $problem"
    }
    finally {
        $resolved = [IO.Path]::GetFullPath($dir)
        if ([IO.Path]::GetDirectoryName($resolved) -eq $fixturesDir -and
            [IO.Path]::GetFileName($resolved) -match '^\.regress-[0-9a-f]{32}$') {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}

try {
    $output = Invoke-RegressionPage
    $results = @($output.results)
    foreach ($test in $results) {
        $label = if ($test.passed -eq $true) { 'ПРОШЛО' } else { 'ПРОВАЛ' }
        $note = if ($test.note) { " — $($test.note)" } else { '' }
        Write-Output ('{0}: {1}{2}' -f $label, $test.name, $note)
        foreach ($known in $test.known) { Write-Output "ИЗВЕСТНО: $known" }
    }
    if ($results.Count -ne 8 -or ($results.id -join ',') -ne '1,2,3,4,5,6,7,8') {
        throw "Ожидалось 8 разных тестов, получено $($results.Count)."
    }
    if ($results | Where-Object { $_.passed -ne $true }) { exit 1 }
    exit 0
}
catch {
    Write-Output "ПРОВАЛ: $($_.Exception.Message)"
    exit 1
}
