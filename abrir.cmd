@echo off
rem Abre o Parada no navegador. Rodar de novo reinicia. "abrir.cmd --parar" so encerra.
node "%~dp0abrir.mjs" %*
if errorlevel 1 pause
