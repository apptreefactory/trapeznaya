$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$utf8 = [Text.UTF8Encoding]::new($false)
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$dir = Join-Path $tempRoot ('trapeznaya-audit-data-' + [guid]::NewGuid().ToString('N'))
try {
    $null = New-Item -ItemType Directory -Path $dir
    $html = [IO.File]::ReadAllText((Join-Path $root 'index.html'), $utf8)
    $fixtures = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'fixtures') -Filter '*.json' -File |
        Where-Object { $_.Name -ne 'expected.json' } | ForEach-Object { [IO.File]::ReadAllText($_.FullName, $utf8) }
    $script = "const auditDataFixtures = [$($fixtures -join ',')].map(file => file.project);`n" +
        [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'audit-data.js'), $utf8)
    $bodyEnd = $html.LastIndexOf('</body>', [StringComparison]::OrdinalIgnoreCase)
    if ($bodyEnd -lt 0) { throw 'Не найден закрывающий тег body.' }
    $page = Join-Path $dir 'check.html'
    [IO.File]::WriteAllText($page, $html.Insert($bodyEnd, "<script>`n$script`n</script>"), $utf8)
    $uri = [uri]::new($page).AbsoluteUri
    foreach ($noSandbox in @($false, $true)) {
        $profile = Join-Path $dir ('profile-' + [int]$noSandbox)
        $edgeArgs = @('--headless=new', '--disable-gpu', ('--user-data-dir="{0}"' -f $profile),
            '--virtual-time-budget=30000', '--dump-dom', '--no-first-run', '--disable-extensions',
            '--disable-background-networking', '--disable-component-update', '--disable-sync',
            '--host-resolver-rules="MAP * ~NOTFOUND"')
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
            if (![Threading.Tasks.Task]::WaitAll([Threading.Tasks.Task[]]@($stdout, $stderr), 50000) -or !$browser.WaitForExit(5000)) {
                if (!$browser.HasExited) { $browser.Kill() }
                $problem = 'Edge превысил время ожидания'
                continue
            }
            $match = [regex]::Match($stdout.Result, '(?s)<pre\s+id="test-results"[^>]*>(.*?)</pre>')
            if ($browser.ExitCode -eq 0 -and $match.Success) {
                $output = [Net.WebUtility]::HtmlDecode($match.Groups[1].Value) | ConvertFrom-Json
                break
            }
            $problem = "Код Edge $($browser.ExitCode), нет результатов в DOM. $(($stderr.Result -split '\r?\n')[0])"
        } finally { $browser.Dispose() }
    }
    if (!$output) { throw $problem }
    if ($output.fatal) { throw $output.fatal }
    foreach ($test in $output.results) {
        $label = if ($test.passed -eq $true) { 'ПРОШЛО' } else { 'ПРОВАЛ' }
        $note = if ($test.note) { " — $($test.note)" } else { '' }
        Write-Output ('{0}: {1}{2}' -f $label, $test.name, $note)
    }
    if ($output.fatal -or @($output.results).Count -ne 14 -or ($output.results | Where-Object { $_.passed -ne $true })) { exit 1 }
    exit 0
} catch {
    Write-Output "ПРОВАЛ: $($_.Exception.Message)"
    exit 1
} finally {
    $resolved = [IO.Path]::GetFullPath($dir)
    if ([IO.Path]::GetDirectoryName($resolved).TrimEnd('\') -eq $tempRoot.TrimEnd('\') -and
        [IO.Path]::GetFileName($resolved) -match '^trapeznaya-audit-data-[0-9a-f]{32}$' -and (Test-Path -LiteralPath $resolved)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
