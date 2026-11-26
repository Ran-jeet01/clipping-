#!/bin/bash

# Navigate to backend directory
cd "$HOME/code/animated-octo-lamp/backend" || exit 1

# Activate virtual environment
source venv/bin/activate

# Start FastAPI server
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
