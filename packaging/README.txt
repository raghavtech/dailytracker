DailyTracker
============

A private home for your pictures, videos and files, running on your own computer.

What you need
-------------
Java 17 or newer. Check with:   java -version
If it's missing, install it from https://adoptium.net (pick "Temurin 17" or newer).

Optional: ffmpeg, to convert videos browsers can't play (AVI, some MOV files) to MP4.
  macOS:   brew install ffmpeg
  Windows: winget install ffmpeg

Start and stop
--------------
Keep all the files in this folder together. You can put the folder anywhere.

macOS / Linux (in a terminal, inside this folder):
  ./dailytracker.sh start
  ./dailytracker.sh stop
  ./dailytracker.sh status

Windows: double-click dailytracker.bat to start. To stop, run in a command prompt:
  dailytracker.bat stop

Then open http://localhost:8080 in your browser.
The first time, click "Sign up". The first account you create becomes the admin.

To use a different port:   PORT=8090 ./dailytracker.sh start
                (Windows:  set PORT=8090 && dailytracker.bat start)

Your data
---------
Everything is stored in the "data" folder next to these files: the database
(dailytracker.db) and your uploaded pictures, videos and files. To back up, stop the
app and copy the "data" folder. To move to another computer, copy the whole folder.

If something goes wrong, the log is in data/app.log.
