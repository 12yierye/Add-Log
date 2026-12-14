@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "node_modules\electron" (
    echo [Add-Log] 首次运行，正在安装依赖……
    call npm install --no-audit --no-fund
    if errorlevel 1 (
        echo [Add-Log] 依赖安装失败，请检查网络后重试。
        pause
        exit /b 1
    )
)

echo [Add-Log] 启动中……
call npx electron .
