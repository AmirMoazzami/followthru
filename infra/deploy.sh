#!/bin/bash
# Creates or updates FollowThru's own AWS resources: Cognito user pool, Postgres, and their secrets.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-west-2}"
vpc=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
subnets=$(aws ec2 describe-subnets --filters "Name=vpc-id,Values=$vpc" --query 'Subnets[].SubnetId' --output text | tr '\t' ',')
aws cloudformation deploy --stack-name followthru --template-file infra/followthru.yaml \
  --capabilities CAPABILITY_IAM --tags app=followthru --no-fail-on-empty-changeset \
  --parameter-overrides "VpcId=$vpc" "SubnetIds=$subnets" ${GEMINI_KEY_VERSION:+"GeminiKeyVersion=$GEMINI_KEY_VERSION"} ${GEMINI_KEY_SOURCE:+"GeminiKeySource=$GEMINI_KEY_SOURCE"}
aws cloudformation describe-stacks --stack-name followthru --query 'Stacks[0].Outputs[].[OutputKey,OutputValue]' --output text
