# Darko: manual testing

Darko is 38, a sales director in Skopje. He earns well, saves nothing, is not technical, and gives the app about a minute a week. Every tap and every choice annoys him.

**After every change to the app, use it as Darko.** Automated tests say that it works; Darko says whether he would put up with it.

1. `tools/darko/start.sh` runs the app with its own local database. The live app is never touched.
2. `python tools/darko/darko.py` signs him up and takes a picture of each main screen in `/tmp/darko`.
3. Do by hand what the change is for, with the `Darko` class: tap, look at the picture, decide the next tap.
4. Look at every picture. Do not judge a screen by its text only.

Write down:

- How many taps it took, and which one he would have given up at.
- What he did not understand.
- Whether anything on the screen is wrong or falsely good news. An overspender told that all is fine is the worst bug.
- The same screens in Macedonian (`Darko(locale='mk-MK')`) when texts changed.
