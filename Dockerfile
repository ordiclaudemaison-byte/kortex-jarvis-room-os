FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV PORT=5175
EXPOSE 5175
CMD ["node", "server.mjs"]
