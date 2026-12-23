#!/bin/bash
# Runs scripts/migrate.mjs inside AWS, where the database can be reached, and prints its log.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PAGER="" AWS_REGION="${AWS_REGION:-us-west-2}"
output() { aws cloudformation describe-stacks --stack-name followthru --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
# The task gets the files inside its start command, which AWS caps at 8 KB, hence brotli.
files=$(node -e '
  const fs = require("fs"), names = ["scripts/migrate.mjs", ...fs.readdirSync("migrations").sort().map((f) => `migrations/${f}`)];
  const all = JSON.stringify(Object.fromEntries(names.map((n) => [n, fs.readFileSync(n, "utf8")])));
  process.stdout.write(require("zlib").brotliCompressSync(all).toString("base64"));
')
unpack="const all=JSON.parse(zlib.brotliDecompressSync(Buffer.from('$files','base64')));for(const d of ['scripts','migrations','certs'])fs.mkdirSync(d);for(const n in all)fs.writeFileSync(n,all[n]);fetch('https://truststore.pki.rds.amazonaws.com/us-west-2/us-west-2-bundle.pem').then(r=>r.text()).then(t=>fs.writeFileSync('certs/rds-us-west-2.crt',t))"
run="mkdir /app && cd /app && node -e \"$unpack\" && npm i --silent pg@8 && node scripts/migrate.mjs && echo migrate: done"
[ ${#run} -lt 8000 ] || { echo "migrate: too big for one task start command (${#run} bytes)"; exit 1; }
overrides=$(RUN="$run" python3 -c 'import json,os; print(json.dumps({"containerOverrides":[{"name":"migrate","command":["sh","-c",os.environ["RUN"]]}]}))')
task=$(aws ecs run-task --cluster followthru --launch-type FARGATE --task-definition followthru-migrate --overrides "$overrides" \
  --network-configuration "awsvpcConfiguration={subnets=[$(output Subnets)],securityGroups=[$(output AppSecurityGroupId)],assignPublicIp=ENABLED}" \
  --query 'tasks[0].taskArn' --output text)
aws ecs wait tasks-stopped --cluster followthru --tasks "$task"
aws logs get-log-events --log-group-name /ecs/followthru --log-stream-name "migrate/migrate/${task##*/}" --query 'events[].message' --output text | tr '\t' '\n'
code=$(aws ecs describe-tasks --cluster followthru --tasks "$task" --query 'tasks[0].containers[0].exitCode' --output text)
[ "$code" = 0 ] || { echo "migrate: failed (exit $code)"; exit 1; }
