$ErrorActionPreference = 'Stop'
$expectedCount = 5
$root = Split-Path -Parent $PSScriptRoot
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$utf8 = [Text.UTF8Encoding]::new($false)
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$dir = Join-Path $tempRoot ('trapeznaya-phone-' + [guid]::NewGuid().ToString('N'))

function Invoke-PhoneChecks {
    $html = [IO.File]::ReadAllText((Join-Path $root 'index.html'), $utf8)
    $checks = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'phone.js'), $utf8)
    $touchDeclaration = 'const isTouch='
    if (([regex]::Matches($html, $touchDeclaration)).Count -ne 1) {
        throw 'В index.html не найдено единственное объявление isTouch.'
    }
    $html = $html.Replace($touchDeclaration, 'let isTouch=')
    $bodyEnd = $html.LastIndexOf('</body>', [StringComparison]::OrdinalIgnoreCase)
    if ($bodyEnd -lt 0) { throw 'В index.html не найден закрывающий тег body.' }
    [IO.File]::WriteAllText((Join-Path $dir 'check.html'), $html.Insert($bodyEnd, "<script>$checks</script>"), $utf8)
    $wrapper = @'
<!doctype html>
<meta charset="utf-8">
<iframe id="phone" width="375" height="812" style="border:0"></iframe>
<script>
const frame = document.getElementById('phone');
window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow) return;
  const result = document.createElement('pre');
  result.id = 'test-results';
  result.textContent = JSON.stringify(event.data);
  document.body.appendChild(result);
});
frame.src = 'check.html';
</script>
'@
    $wrapperPath = Join-Path $dir 'frame.html'
    [IO.File]::WriteAllText($wrapperPath, $wrapper, $utf8)
    $uri = [uri]::new($wrapperPath).AbsoluteUri

    foreach ($noSandbox in @($false, $true)) {
        $profile = Join-Path $dir ('profile-' + [int]$noSandbox)
        $edgeArgs = @(
            '--headless=new', '--disable-gpu', ('--user-data-dir="{0}"' -f $profile),
            '--virtual-time-budget=30000', '--dump-dom', '--no-first-run', '--window-size=1100,950',
            '--allow-file-access-from-files', '--disable-extensions', '--disable-background-networking',
            '--disable-component-update', '--disable-sync', '--host-resolver-rules="MAP * ~NOTFOUND"'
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
            $match = [regex]::Match($stdout.Result, '(?s)<pre\s+id="test-results"[^>]*>(.*?)</pre>')
            if ($browser.ExitCode -eq 0 -and $match.Success) {
                $output = [Net.WebUtility]::HtmlDecode($match.Groups[1].Value) | ConvertFrom-Json
                if ($output.fatal) { throw $output.fatal }
                return $output
            }
            $errorLine = ($stderr.Result -split '\r?\n')[0]
            $problem = "код Edge $($browser.ExitCode), нет результатов в DOM. $errorLine"
        }
        finally { $browser.Dispose() }
    }
    throw $problem
}

try {
    $null = New-Item -ItemType Directory -Path $dir
    $output = Invoke-PhoneChecks
    $results = @($output.results | Sort-Object id)
    foreach ($test in $results) {
        $label = if ($test.passed -eq $true) { 'ПРОШЛО' } else { 'ПРОВАЛ' }
        $note = if ($test.note) { " — $($test.note)" } else { '' }
        Write-Output ('{0}: {1}{2}' -f $label, $test.name, $note)
    }
    if ($results.Count -ne $expectedCount -or ($results.id -join ',') -ne ((1..$expectedCount) -join ',')) {
        throw "Ожидалось $expectedCount разных тестов, получено $($results.Count)."
    }
    if ($results | Where-Object { $_.passed -ne $true }) { exit 1 }
    exit 0
}
catch {
    Write-Output "ПРОВАЛ: $($_.Exception.Message)"
    exit 1
}
finally {
    $resolved = [IO.Path]::GetFullPath($dir)
    if ([IO.Path]::GetDirectoryName($resolved).TrimEnd('\') -eq $tempRoot.TrimEnd('\') -and
        [IO.Path]::GetFileName($resolved) -match '^trapeznaya-phone-[0-9a-f]{32}$' -and
        (Test-Path -LiteralPath $resolved -PathType Container)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
