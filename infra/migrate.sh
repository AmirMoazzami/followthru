#!/bin/bash
# Applies migrations/ to the database from inside AWS, where it can be reached, and prints the log.
# Uses the image tagged "migrate", which infra/deploy-site.sh pushes.
set -euo pipefail
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-west-2}"
output() { aws cloudformation describe-stacks --stack-name followthru --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
task=$(aws ecs run-task --cluster followthru --launch-type FARGATE --task-definition followthru-migrate \
  --network-configuration "awsvpcConfiguration={subnets=[$(output Subnets)],securityGroups=[$(output AppSecurityGroupId)],assignPublicIp=ENABLED}" \
  --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster followthru --tasks "$task"
aws logs get-log-events --log-group-name /ecs/followthru --log-stream-name "migrate/migrate/${task##*/}" --query 'events[].message' --output text | tr '\t' '\n' || true
code=$(aws ecs describe-tasks --cluster followthru --tasks "$task" --query 'tasks[0].containers[0].exitCode' --output text)
[ "$code" = 0 ] || { echo "migrate: failed (exit $code)"; exit 1; }
echo "migrate: done"
