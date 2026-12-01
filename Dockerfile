FROM node:22-bookworm-slim

WORKDIR /app

# Install native build tools for better-sqlite3 if prebuilt binary is unavailable
RUN apt-get update && apt-get install -y python3 make g++ && rm -rf /var/lib/apt/lists/*

# Copy package manifests for workspace caching
COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm install

# Copy application source code (node_modules, data, .env, certs excluded by .dockerignore)
COPY . .

# Build production frontend bundle
RUN npm run build

EXPOSE 3000

CMD ["npm", "start"]
