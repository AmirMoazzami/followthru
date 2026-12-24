#!/bin/bash
# Run this yourself, in your own terminal. It asks for your Stripe keys without showing them, checks them,
# makes the app's own webhook, and saves all of it in AWS Secrets Manager. Nothing is printed or written to disk.
# Start with the test keys (sk_test_, pk_test_). Run it again with the live ones when you are ready.
# Never touches AdVizion's webhooks, prices or keys.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-west-2}"
domain="${DOMAIN:-followthru.advizion.ai}"
url="https://$domain/api/stripe/webhook"
version=$(sed -n "s/^exports.ApiVersion = '\(.*\)';/\1/p" node_modules/stripe/cjs/apiVersion.js)
[ -n "$version" ] || { echo "Run npm install first."; exit 1; }
aws sts get-caller-identity >/dev/null || { echo "Sign in to AWS first."; exit 1; }

echo "Your keys are at https://dashboard.stripe.com/apikeys"
read -rsp "Secret key, or a restricted key (hidden while you paste): " secret; echo
read -rp "Publishable key (starts with pk_): " publishable
read -rp "Email that may see the money page in the app: " admin
case "$secret:$publishable" in
  sk_test_*:pk_test_* | rk_test_*:pk_test_*) mode="test" ;;
  sk_live_*:pk_live_* | rk_live_*:pk_live_*) mode="live" ;;
  *) echo "Those two don't belong together. Both must be test keys, or both live keys."; exit 1 ;;
esac

# The key goes in through a pipe, so it never shows up in the list of running programs.
call() { local path="$1"; shift; printf 'user = "%s:"\n' "$secret" | curl -sS -K - -H "Stripe-Version: $version" "https://api.stripe.com/v1/$path" "$@"; }
field() { python3 -c 'import json,sys
d=json.load(sys.stdin)
if "error" in d: sys.exit("Stripe said: " + d["error"].get("message", "no"))
for k in sys.argv[1:]: d=d.get(k) if isinstance(d, dict) else None
print("" if d is None else d)' "$@"; }

for need in customers payment_intents refunds; do call "$need?limit=1" -G | field object >/dev/null; done
echo "Keys work ($mode mode)."

old=$(call "webhook_endpoints?limit=100" -G | python3 -c 'import json,sys
d=json.load(sys.stdin)
if "error" in d: sys.exit("Stripe said: " + d["error"].get("message", "no"))
print(" ".join(e["id"] for e in d["data"] if e["url"] == sys.argv[1] and e.get("metadata", {}).get("app") == "followthru"))' "$url")

made=$(call webhook_endpoints -d "url=$url" -d "api_version=$version" -d "description=FollowThru deposits" -d "metadata[app]=followthru" \
  -d "enabled_events[]=payment_intent.succeeded" -d "enabled_events[]=payment_intent.payment_failed" -d "enabled_events[]=refund.failed" \
  -d "enabled_events[]=charge.dispute.created" -d "enabled_events[]=charge.dispute.updated" -d "enabled_events[]=charge.dispute.closed")
webhook=$(printf '%s' "$made" | field secret)
[ -n "$webhook" ] || { echo "Stripe didn't return the webhook's secret."; exit 1; }
echo "Webhook made for $url."

# Lets Apple Pay and Google Pay show up on the site. Cards work without it.
if call payment_method_domains -d "domain_name=$domain" | field id >/dev/null 2>&1; then echo "Apple Pay and Google Pay are on for $domain."
else echo "Apple Pay needs one more step: add $domain at https://dashboard.stripe.com/settings/payment_method_domains"; fi

save() { SECRET="$secret" PUBLISHABLE="$publishable" WEBHOOK="$webhook" ADMIN="$admin" python3 -c 'import json,os
print(json.dumps({"secret": os.environ["SECRET"], "publishable": os.environ["PUBLISHABLE"], "webhook": os.environ["WEBHOOK"], "admin": os.environ["ADMIN"]}), end="")'; }
if aws secretsmanager describe-secret --secret-id followthru/STRIPE >/dev/null 2>&1; then
  save | aws secretsmanager put-secret-value --secret-id followthru/STRIPE --secret-string file:///dev/stdin >/dev/null
else
  save | aws secretsmanager create-secret --name followthru/STRIPE --description "FollowThru's own Stripe keys and webhook" \
    --tags Key=app,Value=followthru --secret-string file:///dev/stdin >/dev/null
fi
for id in $old; do call "webhook_endpoints/$id" -X DELETE | field id >/dev/null && echo "Removed the app's previous webhook."; done
echo "Saved ($mode mode). Now put the site online again with infra/deploy-site.sh, or tell Claude the keys are in."
