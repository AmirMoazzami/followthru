FROM public.ecr.aws/docker/library/node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 npx next build
# scripts/migrate.mjs uses pg directly, which the traced server may not carry whole.
RUN node -e 'const fs=require("fs"),seen=new Set();(function add(n){if(seen.has(n)||!fs.existsSync(`node_modules/${n}`))return;seen.add(n);fs.cpSync(`node_modules/${n}`,`.next/standalone/node_modules/${n}`,{recursive:true});Object.keys(JSON.parse(fs.readFileSync(`node_modules/${n}/package.json`)).dependencies??{}).forEach(add)})("pg")'

FROM public.ecr.aws/docker/library/node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=4877
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY migrations ./migrations
COPY scripts ./scripts
COPY certs ./certs
USER node
EXPOSE 4877
# Set here because ECS sets HOSTNAME itself, and the server would listen on that address only.
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node server.js"]
