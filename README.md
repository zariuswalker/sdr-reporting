# SDR team reports

## Publish to Netlify
Drag-and-drop upload will not work, because the app needs its server function. Use the command line
(needs Node.js 20 or newer). From this folder:

    npm install
    npx netlify-cli login
    npx netlify-cli deploy --prod        # choose "create a new site" the first time

Then in Netlify: Project configuration > Environment variables, add these four, each a
different passcode of at least 12 characters (a password manager can generate them):

    PASS_ZARRIUS   PASS_ALEX   PASS_KORBIN   PASS_SYDNEY

Mark them as secret, then deploy again so they take effect:

    npx netlify-cli deploy --prod

Send each person only their own passcode.

## Check before real use
1. Sign in as a manager, save a test daily report, sign out.
2. Sign in as Sydney and confirm the counts show. Then save zeros over them.

## Change things
- Reps: each manager adds and removes them on the My team tab
- Manager names and starting rosters: TEAMS at the top of netlify/functions/api.mjs
- After any change, deploy again.

## Rules in this version
- Managers enter daily counts: sets by DM/NDM and by A/B/C. Sets are scored outside the app.
- DM + NDM must equal A + B + C.
- Managers see and edit only their own team. Sydney sees all three and cannot edit.
