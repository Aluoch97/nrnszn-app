# Team login (/team): setup

The Team login page (www.nrnszn.com/team, linked in the footer) holds the team's SOPs. Each person signs in with their OWN
NuRenaissance account; there is no shared password, and the /admin password is never given out.

## Switch it on (once)
1. Cloudflare > Workers & Pages > nrnszn-app > Settings > Variables and Secrets > Add.
2. Type: Text. Name: `TEAM_EMAILS`. Value: the e-mail addresses of the team, separated by commas
   (for example `pat@example.com, sam@example.com`). Production.
3. Deployments > Retry deployment (new variables only arrive with a new deployment).

You (the owner) are always let in through `ADMIN_EMAILS`, so you do not need to be on `TEAM_EMAILS` too.
The NuRenaissance accounts must already be switched on (`ACCOUNTS_DB` + `NRN_ACCOUNT_SECRET`, see docs/accounts-setup.md).
/admin > Setup checklist shows whether `TEAM_EMAILS` exists.

## Add or remove a person
- Add: put their e-mail in `TEAM_EMAILS`, redeploy, and tell them to open www.nrnszn.com/team and sign in with THAT e-mail
  (Google or an e-mail link).
- Remove: take their e-mail out of `TEAM_EMAILS` and redeploy. They lose access straight away; nothing else changes.

## What they see
- Signed out: a Sign in button (it comes back to /team).
- Signed in with an address that is not on the list: "Not on the team list", with the address they used.
- On the list: every SOP, each one step by step. Steps with a box can be ticked; the ticks are kept on that device only.

## Adding or changing an SOP
SOPs are files in `sops/` (see `sops/README.md`). They are not public files: the build bundles them into the server code
(`scripts/gen-sops.mjs` writes `src/edge/sops-data.js`), and `/api/team` hands them only to people on the list.
