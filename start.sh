#!/bin/bash
cd /Users/minseo/Documents/QuizApp
source /Users/minseo/Documents/QuizApp/venv/bin/activate
/Users/minseo/Documents/QuizApp/venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000
