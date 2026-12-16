#!/bin/bash
# Creates the production database logins and stores every production secret where it belongs:
# the Vercel project's environment variables and the GitHub repository's Actions secrets.
#
# Prints the names it sets, never a value. Values travel by pipe, and database connections use
# environment variables, so no secret appears on screen or in the process list.
#
# Run it again to change the secrets: each login gets a new password and every stored value is
# replaced. After a change, redeploy the site so it reads the new values.
#
# Needs, from the repository root:
#   .env.neon  written by `vercel env pull .env.neon --environment development --yes`
#   .env       for SOCRATA_APP_TOKEN
#   the vercel, gh, psql and openssl commands, signed in to the Scatterday team and the repository.
set -euo pipefail
cd "$(dirname "$0")/.."

SITE_URL="https://nyc-housing-pledge-tracker.vercel.app"

# The value of NAME in FILE, without surrounding quotes.
value_of() {
  sed -n "s/^$2=//p" "$1" | head -n 1 | sed -e 's/^"//' -e 's/"$//'
}

for file in .env.neon .env; do
  [ -f "$file" ] || { echo "Missing $file in the repository root." >&2; exit 1; }
done

OWNER_DIRECT=$(value_of .env.neon DATABASE_URL_UNPOOLED)
POOLED_HOST=$(value_of .env.neon PGHOST)
DIRECT_HOST=$(value_of .env.neon PGHOST_UNPOOLED)
DATABASE=$(value_of .env.neon PGDATABASE)
OWNER=$(value_of .env.neon PGUSER)
OWNER_PASSWORD=$(value_of .env.neon PGPASSWORD)
SOCRATA=$(value_of .env SOCRATA_APP_TOKEN)
for name in OWNER_DIRECT POOLED_HOST DIRECT_HOST DATABASE OWNER OWNER_PASSWORD SOCRATA; do
  [ -n "${!name}" ] || { echo "Missing a value for $name; check .env.neon and .env." >&2; exit 1; }
done

# Run SQL from standard input as the owner, over the direct connection.
as_owner() {
  PGHOST="$DIRECT_HOST" PGDATABASE="$DATABASE" PGUSER="$OWNER" PGPASSWORD="$OWNER_PASSWORD" \
    PGSSLMODE=require psql -X -q -v ON_ERROR_STOP=1
}

# Hexadecimal passwords need no escaping in SQL or in a connection string.
WEB_PASSWORD=$(openssl rand -hex 24)
REVIEW_PASSWORD=$(openssl rand -hex 24)
REVALIDATE_SECRET=$(openssl rand -hex 32)

echo "Setting up the database roles and logins"
as_owner < db/roles.sql
as_owner <<SQL
do \$\$
begin
  if exists (select from pg_roles where rolname = 'tracker_web') then
    alter role tracker_web with login password '$WEB_PASSWORD';
  else
    create role tracker_web login password '$WEB_PASSWORD';
  end if;
  if exists (select from pg_roles where rolname = 'tracker_review') then
    alter role tracker_review with login password '$REVIEW_PASSWORD';
  else
    create role tracker_review login password '$REVIEW_PASSWORD';
  end if;
end
\$\$;
grant web_reader to tracker_web;
grant link_reviewer to tracker_review;
alter role tracker_web set statement_timeout = '30s';
alter role tracker_review set statement_timeout = '30s';
SQL

# Each login connects through Neon's pooled host, which the web app's driver is set up for.
WEB_URL="postgresql://tracker_web:$WEB_PASSWORD@$POOLED_HOST/$DATABASE?sslmode=require"
REVIEW_URL="postgresql://tracker_review:$REVIEW_PASSWORD@$POOLED_HOST/$DATABASE?sslmode=require"

# A quick check that each login works, without printing anything secret.
PGHOST="$POOLED_HOST" PGDATABASE="$DATABASE" PGUSER=tracker_web PGPASSWORD="$WEB_PASSWORD" PGSSLMODE=require \
  psql -X -q -A -t -c "select 'Web login reads ' || count(*) || ' mart rows of source metadata' from mart.meta"
PGHOST="$POOLED_HOST" PGDATABASE="$DATABASE" PGUSER=tracker_review PGPASSWORD="$REVIEW_PASSWORD" PGSSLMODE=require \
  psql -X -q -A -t -c "select 'Review login sees ' || count(*) || ' queued links' from core.link_review_queue"

# vercel_env NAME ENVIRONMENT VALUE: store a sensitive Vercel variable, replacing any old value.
vercel_env() {
  printf '%s' "$3" | vercel env add "$1" "$2" --sensitive --force > /dev/null 2>&1 \
    || { echo "Could not set $1 for $2 in Vercel." >&2; exit 1; }
  echo "Vercel: $1 ($2)"
}

# github_secret NAME VALUE: store a GitHub Actions secret, replacing any old value.
github_secret() {
  printf '%s' "$2" | gh secret set "$1" > /dev/null \
    || { echo "Could not set the GitHub secret $1." >&2; exit 1; }
  echo "GitHub secret: $1"
}

vercel_env DATABASE_URL_READONLY production "$WEB_URL"
vercel_env DATABASE_URL_READONLY preview "$WEB_URL"
vercel_env DATABASE_URL_REVIEW production "$REVIEW_URL"
vercel_env REVALIDATE_SECRET production "$REVALIDATE_SECRET"

github_secret DATABASE_URL "$OWNER_DIRECT"
github_secret SOCRATA_APP_TOKEN "$SOCRATA"
github_secret REVALIDATE_SECRET "$REVALIDATE_SECRET"
gh variable set SITE_URL --body "$SITE_URL" > /dev/null && echo "GitHub variable: SITE_URL"

echo "Done. Set ADMIN_PASSWORD in the Vercel dashboard when you want the live review page open."
