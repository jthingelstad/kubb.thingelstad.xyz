# For `wrangler dev` and the driver on this machine only (README.md "Configuration").
# cp .dev.vars.tpl .dev.vars && chmod 600 .dev.vars, then set any local value
# (openssl rand -hex 24). Never deployed: the Worker's deploy has no DEV_KEY.
# `npm run dev` gives the local server its own PUSH_SECRET.
DEV_KEY=
