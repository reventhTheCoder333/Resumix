@echo off
cd /d "%~dp0"
if not exist .env (
  echo Copy .env.example to .env and add your OPENAI_API_KEY first.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo Starting Resumix at http://localhost:5001
start http://localhost:5001
npm start
