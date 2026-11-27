@echo off
title Ted JUS — Ponte Local CORS (OmniRoute :20128 + Ollama :11434)
cd /d "%~dp0"
echo Iniciando Ponte Local CORS em http://127.0.0.1:20129 ...
start "" "index.html"
node scripts\web-bridge.mjs
pause
