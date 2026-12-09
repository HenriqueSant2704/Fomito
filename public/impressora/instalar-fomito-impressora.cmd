@echo off
rem Fomito Impressora: instala e liga o programinha que manda a notinha direto para a impressora termica.
rem Roda sem administrador. Fica em %LOCALAPPDATA%\FomitoImpressora e liga sozinho quando o Windows abre.
echo.
echo  Instalando o Fomito Impressora...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText('%~f0'); $i = $t.LastIndexOf('#FOMITO-PS1'); $d = Join-Path $env:LOCALAPPDATA 'FomitoImpressora'; New-Item -ItemType Directory -Force -Path $d | Out-Null; [IO.File]::WriteAllText((Join-Path $d 'fomito-impressora.ps1'), $t.Substring($i))"
if errorlevel 1 goto erro
powershell -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\FomitoImpressora\fomito-impressora.ps1" -Instalar
if errorlevel 1 goto erro
echo.
echo  Pronto! O Fomito Impressora esta ligado e vai ligar sozinho quando o computador abrir.
echo  Volte ao painel do Fomito: Configuracoes, Impressora, Impressao direta.
echo.
pause
exit /b 0
:erro
echo.
echo  Nao foi possivel instalar. Tire um print desta tela e mande para o suporte.
pause
exit /b 1

#FOMITO-PS1
# Fomito Impressora (08/12/2026): recebe a notinha do painel do Fomito (http://localhost:9123) e manda direto para a
# impressora termica em ESC/POS (modo RAW do Windows). Nao depende do driver nem do tamanho de papel do Windows:
# a impressora imprime com a letra dela, na largura da bobina, e corta o papel no fim.
param([switch]$Instalar)
$ErrorActionPreference = 'Stop'
$porta = 9123
$versao = '1'
$pasta = Join-Path $env:LOCALAPPDATA 'FomitoImpressora'
$log = Join-Path $pasta 'registro.txt'
function Registrar($msg) {
  try {
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 512KB) { Remove-Item $log -Force }
    Add-Content -Path $log -Value ("{0:dd/MM/yyyy HH:mm:ss}  {1}" -f (Get-Date), $msg)
  } catch { }
}

# Instalacao (pelo instalar-fomito-impressora.cmd): desliga a versao antiga, liga sozinho quando o Windows abre e liga agora
if ($Instalar) {
  Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.ProcessId -ne $PID -and $_.CommandLine -like '*fomito-impressora.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500
  $vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'FomitoImpressora.vbs'
  $ps1 = $MyInvocation.MyCommand.Path
  $linha = 'CreateObject("WScript.Shell").Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""' + $ps1 + '""", 0'
  [IO.File]::WriteAllText($vbs, $linha, [Text.Encoding]::Unicode)
  Start-Process wscript.exe -ArgumentList ('"' + $vbs + '"')
  for ($n = 0; $n -lt 20; $n++) {
    Start-Sleep -Milliseconds 500
    try {
      $r = Invoke-RestMethod -Uri "http://localhost:$porta/status" -TimeoutSec 2
      Write-Host ''
      Write-Host '  Impressoras encontradas neste computador:'
      $r.impressoras | ForEach-Object { Write-Host "   - $_" }
      exit 0
    } catch { }
  }
  Write-Host '  O programa nao respondeu. Veja o arquivo registro.txt na pasta' $pasta
  exit 1
}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FomitoRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool OpenPrinter(string nome, out IntPtr h, IntPtr padrao);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] public static extern int StartDocPrinter(IntPtr h, int nivel, [In] DOCINFO doc);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] public static extern bool WritePrinter(IntPtr h, byte[] dados, int tamanho, out int escritos);
  public static void Enviar(string impressora, byte[] dados) {
    IntPtr h;
    if (!OpenPrinter(impressora, out h, IntPtr.Zero)) throw new Exception("Impressora nao encontrada: " + impressora);
    try {
      DOCINFO doc = new DOCINFO();
      doc.pDocName = "Fomito - notinha";
      doc.pDataType = "RAW";
      if (StartDocPrinter(h, 1, doc) == 0) throw new Exception("O Windows recusou a impressao (erro " + Marshal.GetLastWin32Error() + ")");
      try {
        StartPagePrinter(h);
        int escritos;
        if (!WritePrinter(h, dados, dados.Length, out escritos)) throw new Exception("Falha ao enviar para a impressora (erro " + Marshal.GetLastWin32Error() + ")");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@

function Impressoras() {
  @(Get-CimInstance Win32_Printer | ForEach-Object { $_.Name })
}

# Monta a notinha em ESC/POS: inicia, tabela de letras PC850, texto centralizado na bobina, avanca e corta.
function Notinha([string]$texto, [int]$colunas, [bool]$cortar) {
  $enc = [Text.Encoding]::GetEncoding(850)
  $ms = New-Object IO.MemoryStream
  $escrever = { param([byte[]]$b) $ms.Write($b, 0, $b.Length) }
  & $escrever ([byte[]](0x1B, 0x40, 0x1B, 0x74, 2, 0x1B, 0x32))
  $linhas = $texto.Replace("`r", '') -split "`n"
  $maior = ($linhas | ForEach-Object { $_.Length } | Measure-Object -Maximum).Maximum
  if (-not $maior) { $maior = 0 }
  $recuo = ' ' * [Math]::Max(0, [Math]::Floor(($colunas - [Math]::Min($maior, $colunas)) / 2))
  foreach ($l in $linhas) {
    & $escrever ($enc.GetBytes($recuo + $l))
    & $escrever ([byte[]](0x0A))
  }
  & $escrever ([byte[]](0x1B, 0x64, 4))
  if ($cortar) { & $escrever ([byte[]](0x1D, 0x56, 0x42, 0x00)) }
  , $ms.ToArray()
}

function Responder($res, [int]$codigo, $obj) {
  $json = $obj | ConvertTo-Json -Depth 4 -Compress
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $res.StatusCode = $codigo
  $res.ContentType = 'application/json; charset=utf-8'
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
}

# So o Fomito pode mandar imprimir: os sites do Render (Teste e Producao), o proprio computador e, se um dia o
# restaurante tiver dominio proprio, os enderecos escritos em origens.txt (um por linha, ex.: https://pedidos.exemplo.com.br)
$extras = @()
$arqOrigens = Join-Path $pasta 'origens.txt'
if (Test-Path $arqOrigens) { $extras = @(Get-Content $arqOrigens | ForEach-Object { $_.Trim().TrimEnd('/') } | Where-Object { $_ }) }
function OrigemPermitida([string]$origem) {
  if (-not $origem) { return $true }
  if ($origem -match '^https://[a-z0-9-]+\.onrender\.com$') { return $true }
  if ($origem -match '^http://(localhost|127\.0\.0\.1)(:\d+)?$') { return $true }
  return $extras -contains $origem
}

$ouvinte = New-Object Net.HttpListener
$ouvinte.Prefixes.Add("http://localhost:$porta/")
try { $ouvinte.Start() } catch { Registrar "Nao abriu a porta $porta (ja esta ligado?): $($_.Exception.Message)"; exit 1 }
Registrar "Fomito Impressora $versao ligado na porta $porta"

while ($ouvinte.IsListening) {
  $ctx = $ouvinte.GetContext()
  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $origem = $req.Headers['Origin']
    if (OrigemPermitida $origem) {
      if ($origem) { $res.AddHeader('Access-Control-Allow-Origin', $origem); $res.AddHeader('Vary', 'Origin') }
      $res.AddHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      $res.AddHeader('Access-Control-Allow-Headers', 'Content-Type')
      $res.AddHeader('Access-Control-Allow-Private-Network', 'true')
    }
    $caminho = $req.Url.AbsolutePath.TrimEnd('/')
    if (-not (OrigemPermitida $origem)) {
      Responder $res 403 @{ ok = $false; erro = 'Site nao permitido' }
    } elseif ($req.HttpMethod -eq 'OPTIONS') {
      $res.StatusCode = 204
    } elseif ($req.HttpMethod -eq 'GET' -and ($caminho -eq '/status' -or $caminho -eq '')) {
      Responder $res 200 @{ ok = $true; programa = 'Fomito Impressora'; versao = $versao; impressoras = [object[]](Impressoras) }
    } elseif ($req.HttpMethod -eq 'POST' -and $caminho -eq '/imprimir') {
      $leitor = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
      $corpo = $leitor.ReadToEnd() | ConvertFrom-Json
      $impressora = [string]$corpo.impressora
      if (-not $impressora) { throw 'Escolha a impressora no painel (Configuracoes, Impressora).' }
      $colunas = 48; if ($corpo.colunas) { $colunas = [int]$corpo.colunas }
      $vias = 1; if ($corpo.vias) { $vias = [Math]::Min(3, [Math]::Max(1, [int]$corpo.vias)) }
      $dados = Notinha ([string]$corpo.texto) $colunas ($corpo.cortar -ne $false)
      for ($v = 0; $v -lt $vias; $v++) { [FomitoRaw]::Enviar($impressora, $dados) }
      Registrar "Impresso em '$impressora' ($vias via(s))"
      Responder $res 200 @{ ok = $true }
    } else {
      Responder $res 404 @{ ok = $false; erro = 'Caminho desconhecido' }
    }
  } catch {
    $msg = "$($_.Exception.Message)"
    Registrar "ERRO: $msg"
    try { Responder $res 500 @{ ok = $false; erro = $msg } } catch { }
  } finally {
    try { $res.Close() } catch { }
  }
}
