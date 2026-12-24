#!/bin/bash
# Puts the current commit online: builds the image, applies migrations, then swaps the server over.
# If the new server doesn't come up healthy, AWS goes back to the old one.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-west-2}"
domain="${DOMAIN:-followthru.advizion.ai}" zone="${ZONE:-advizion.ai}"
output() { aws cloudformation describe-stacks --stack-name followthru --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
secret() { aws secretsmanager describe-secret --secret-id "followthru/$1" --query ARN --output text; }
# Real deposits are on once infra/stripe-keys.sh has saved the keys. If AWS can't say whether it has, stop here:
# going online without the keys would stop refunds.
stripe=$(aws secretsmanager list-secrets --filters Key=name,Values=followthru/STRIPE \
  --query "SecretList[?Name=='followthru/STRIPE'].[ARN,LastChangedDate]" --output text)
read -r stripe_arn stripe_version <<< "$stripe" || true
tag=$(git rev-parse --short=12 HEAD)
repo=$(output RepositoryUri)

aws ecr get-login-password | docker login --username AWS --password-stdin "${repo%%/*}"
# From the commit, not the folder, so what is online is always in git.
git archive HEAD | docker buildx build --platform linux/arm64 --provenance=false -t "$repo:$tag" -t "$repo:migrate" --push -
infra/migrate.sh

aws cloudformation deploy --stack-name followthru-site --template-file infra/site.yaml --tags app=followthru --no-fail-on-empty-changeset \
  --parameter-overrides "Image=$repo:$tag" "Domain=$domain" \
  "HostedZoneId=$(aws route53 list-hosted-zones-by-name --dns-name "$zone" --query 'HostedZones[0].Id' --output text | sed 's#.*/##')" \
  "VpcId=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)" \
  "SubnetIds=$(output Subnets)" "AppSecurityGroupId=$(output AppSecurityGroupId)" \
  "ExecutionRoleArn=$(output ExecutionRoleArn)" "AppTaskRoleArn=$(output AppTaskRoleArn)" \
  "UserPoolId=$(output UserPoolId)" "UserPoolClientId=$(output UserPoolClientId)" \
  "DatabaseUrlArn=$(secret DATABASE_URL)" "CognitoClientSecretArn=$(secret COGNITO_CLIENT_SECRET)" \
  "CronSecretArn=$(secret CRON_SECRET)" "ConnectionsKeyArn=$(secret CONNECTIONS_KEY)" "GeminiKeyArn=$(secret GEMINI_API_KEY)" \
  "StripeArn=$stripe_arn" "StripeVersion=$stripe_version"
curl -fsS -o /dev/null -w "https://$domain answered %{http_code}\n" "https://$domain/api/config"
