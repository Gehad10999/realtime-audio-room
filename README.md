# Real-Time Audio Room
### Scalable WebSocket Infrastructure

A real-time, multi-user audio room application built to demonstrate how WebSocket-based applications can scale across multiple backend instances while maintaining shared room state and cross-instance communication.

The project uses two independent WebSocket connections per client:

- **Room Socket** — room membership, participant updates, and text messages.
- **Audio Socket** — audio recording chunks and audio delivery.

Redis is used for shared room state and Pub/Sub messaging between backend instances. The application can run locally with one backend instance or on AWS with multiple ECS Fargate tasks behind an Application Load Balancer.

> **Project status:** Working mini-project / infrastructure prototype. The implementation demonstrates multi-instance room and audio communication. It is not intended to be presented as a fully production-hardened communication platform.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Repository Structure](#repository-structure)
- [Prerequisites](#prerequisites)
- [Run Locally](#run-locally)
- [Start the Frontend](#start-the-frontend)
- [Frontend Configuration](#frontend-configuration)
- [WebSocket Protocol Overview](#websocket-protocol-overview)
- [Redis Design](#redis-design)
- [AWS Infrastructure](#aws-infrastructure)
- [AWS Deployment](#aws-deployment)
- [Test Scenarios](#test-scenarios)
- [Health Check and Troubleshooting](#health-check-and-troubleshooting)
- [Known Limitations and Next Steps](#known-limitations-and-next-steps)
- [Cleanup](#cleanup)

---

## Features

- Create and join shared audio rooms.
- Track room participants and participant connection state.
- Exchange text messages inside a room.
- Record audio in the browser and transmit audio data through the Audio WebSocket.
- Receive and play audio sent by other room participants.
- Keep room state in Redis rather than relying only on in-memory backend state.
- Broadcast room and audio events between backend instances using Redis Pub/Sub.
- Reconnect Room Socket and Audio Socket independently.
- Restore room membership after a Room Socket reconnect, subject to the application's reconnection grace period.
- Run multiple backend instances without requiring clients in the same room to connect to the same instance.
- Expose a health endpoint that checks backend and Redis connectivity.

## Architecture

### High-level architecture

```text
                         Browser Clients
                    +----------+  +----------+
                    | Client A |  | Client B |
                    +----+-----+  +-----+----+
                         |              |
              Room WS + Audio WS  Room WS + Audio WS
                         |              |
                         +------+-------+
                                |
                     +----------v-----------+
                     | Application Load     |
                     | Balancer (HTTP :80)  |
                     | WebSocket Upgrade    |
                     +----------+-----------+
                                |
                    +-----------+-----------+
                    |                       |
             +------------------+   +------------------+
             |    ECS Task 1    |   |    ECS Task 2    |
             |                  |   |                  |
             | Node.js Server   |   | Node.js Server   |
             |                  |   |                  |
             | Room WS Handler  |   | Room WS Handler  |
             | Audio WS Handler |   | Audio WS Handler |
             |                  |   |                  |
             | HTTP /health     |   | HTTP /health     |
             +--------+---------+   +--------+---------+
                      |                      |
                      +----------+-----------+
                                 |
                      +----------v----------+
                      | Redis / ElastiCache |
                      |                     |
                      | Shared Room State   |
                      | Redis Pub/Sub       |
                      |                     |
                      | rooms:events        |
                      | rooms:audio         |
                      +---------------------+
```

### Why Redis is required

A WebSocket connection is handled by one backend process. With multiple ECS tasks, two users in the same room may be connected to different processes.

If room state and event delivery existed only in local memory, one task would not automatically know about participants or messages handled by another task.

This project addresses that by using:

1. **Redis shared state** to store room and participant information.
2. **Redis Pub/Sub** to distribute room events and audio data between backend instances.
3. **Local socket registries** on each backend instance to deliver received events to clients connected to that instance.

Redis is the coordination layer; it does not replace the WebSocket connections between browsers and backend instances.

### WebSocket routing

The ALB forwards WebSocket upgrade requests to the ECS target group. Both WebSocket endpoints use the same backend service:

- `/ws/room`
- `/ws/audio`

The two sockets are independent connections. Without stickiness, they are not guaranteed to land on the same ECS task. The application is designed to support communication across tasks through Redis.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Backend | Node.js, TypeScript, Express |
| WebSockets | `ws` |
| Redis client | `ioredis` |
| Shared state | Redis |
| Cross-instance messaging | Redis Pub/Sub |
| Frontend | HTML, CSS, JavaScript |
| Local infrastructure | Docker, Docker Compose |
| Container image | Docker |
| Image registry | Amazon ECR |
| Compute | Amazon ECS Fargate |
| Load balancing | Application Load Balancer |
| Managed Redis | Amazon ElastiCache |
| Logs | Amazon CloudWatch Logs |
| Infrastructure as Code | Terraform |

---

## Repository Structure

The repository is organized into backend, frontend, and Terraform infrastructure components.

```text
realtime-audio-room/
├── backend/
│   └── src/
│       ├── audio/
│       ├── room/
│       ├── ...
│       └── server.ts
├── frontend/
│   ├── index.html
│   ├── ...
│   └── ...
├── terraform/
│   ├── providers.tf
│   ├── variables.tf
│   ├── networking.tf
│   ├── security-groups.tf
│   ├── ecr.tf
│   ├── iam.tf
│   ├── ecs.tf
│   ├── alb.tf
│   ├── redis.tf
│   ├── outputs.tf
│   └── terraform.tfvars.example
├── Dockerfile
├── docker-compose.yml
├── .dockerignore
├── .gitignore
└── package.json
```

---

## Prerequisites

### Local development

- Node.js **22**
- npm
- Docker Desktop (recommended for the simplest local setup)
- Python 3 (only to serve the static frontend using Python's built-in HTTP server)

### AWS deployment

- AWS CLI configured with an account/profile that has the required permissions.
- Terraform **1.5+** (the project was validated with Terraform 1.17.3).
- Docker.
- Access to create/manage the project's ECS, ALB, ElastiCache, IAM, ECR, CloudWatch, and networking resources.

The Terraform configuration uses an existing default VPC and existing public subnets. It does not create or own the VPC itself.

---

## Run Locally

There are two ways to run the backend:

- **Recommended:** Docker Compose starts Redis and one backend container.
- **Manual:** run Redis separately and start the backend through npm.

### Option A — Docker Compose (recommended)

From the repository root:

```bash
docker compose up --build
```

This starts:

| Service | Local address |
|---|---|
| Backend | `http://localhost:8000` |
| Health check | `http://localhost:8000/health` |
| Redis | `localhost:6379` |

The backend container connects to Redis using:

```text
redis://redis:6379
```

The Compose configuration includes:

- A Redis 7 Alpine container.
- Persistent Redis data using a Docker volume.
- Redis and backend health checks.
- Backend startup dependency on Redis health.
- Backend port mapping `8000:8000`.

To stop the containers:

```bash
docker compose down
```

To stop the containers and remove the local Redis volume as well:

```bash
docker compose down -v
```

> `down -v` deletes the local Redis volume and its stored data. Use it only when that data is no longer needed.

### Option B — Manual backend startup

1. Install dependencies from the repository root:

   ```bash
   npm install
   ```

2. Start a local Redis server. For example, using Docker:

   ```bash
   docker run --name realtime-audio-redis \
     -p 6379:6379 \
     -d redis:7-alpine
   ```

3. Configure the backend environment. The backend needs at least:

   ```env
   PORT=8000
   REDIS_URL=redis://localhost:6379
   ```

   Put these values in the backend's local environment file if the current backend configuration loads variables from one. Do not commit real secrets or local `.env` files.

4. Start the backend using the development script defined in the backend workspace's `package.json`:

   ```bash
   npm run dev --workspace=backend
   ```

   If the workspace script has been renamed, run `npm run` from the backend workspace to see the available scripts.

5. Confirm that the backend is listening on port `8000` and Redis is connected. The server initializes Redis command, publisher, and subscriber connections and subscribes to the Pub/Sub channels before accepting requests.

---

## Start the Frontend

The frontend is a static HTML/CSS/JavaScript application; it does not require a Vite or React development server.

Open a terminal and navigate to the frontend directory:

```bash
cd frontend
python -m http.server 5500
```

Open:

```text
http://localhost:5500
```

The default frontend configuration connects to the backend on the same host using port `8000`.

For example, when the frontend is opened at `http://localhost:5500`, the WebSocket URLs are:

```text
ws://localhost:8000/ws/room
ws://localhost:8000/ws/audio
```

Keep the frontend server and backend running in separate terminals.

---

## Frontend Configuration

The frontend supports three connection modes through URL query parameters.

### 1. Local backend

```text
http://localhost:5500/
```

Connects to the backend on the current hostname, port `8000` by default.

A custom local backend port can be selected using:

```text
http://localhost:5500/?backend=8001
```

### 2. Direct connection to an ECS task

For testing two different ECS tasks directly, use the task's reachable public IP:

```text
http://localhost:5500/?host=<TASK_PUBLIC_IP>
```

Example format:

```text
http://localhost:5500/?host=203.0.113.10
```

Replace the example address with the current task IP. ECS task public IPs can change when tasks are replaced or restarted.

The direct-task mode uses port `8000`. It is intended for controlled infrastructure testing, not as the normal application entry point.

### 3. Connect through the AWS ALB

```text
http://localhost:5500/?backend=aws
```

This selects the ALB hostname configured in the frontend's backend configuration module (the current address may change when the ALB is recreated).

If the ALB is recreated, its DNS name may change. Update the configured ALB hostname before using this mode.

### Important security note

Direct task access may require a temporary inbound security-group rule during testing. After direct-IP testing, remove that temporary rule. Keep the normal ECS inbound rule that allows port `8000` **from the ALB security group**.

Do not expose the ECS task port to the entire internet. The intended public entry point is the ALB.

---

## WebSocket Protocol Overview

The application uses two separate WebSocket connections.

| Endpoint | Responsibility |
|---|---|
| `/ws/room` | Room lifecycle, membership, participant state, text messages, and room events |
| `/ws/audio` | Audio connection, audio events, and binary audio chunks |

### Room Socket

The Room Socket is responsible for room-related coordination, including:

- Creating and joining rooms.
- Participant join and leave events.
- Participant connection/disconnection state.
- Text messages.
- Room event synchronization and reconnection handling.

### Audio Socket

The Audio Socket is responsible for audio communication:

- It is associated with a room membership.
- The browser records audio using the MediaRecorder API.
- Audio data is sent as chunks through the Audio WebSocket.
- The backend broadcasts audio data through Redis Pub/Sub when the sender and receiver are connected to different backend instances.
- Receiving clients reconstruct and play the received audio.

### Reconnection

Room Socket and Audio Socket reconnection are handled independently.

The room implementation includes a reconnection grace period (currently 30 seconds in the implementation) so a temporarily disconnected participant can reconnect without being immediately treated as permanently gone.

A successful Room Socket reconnection does not mean the Audio Socket is automatically healthy; the audio connection should be checked and re-established independently.

---

## Redis Design

The backend uses separate Redis connections for:

- Normal Redis commands.
- Pub/Sub publishing.
- Pub/Sub subscription.

This separation avoids using a subscribed Redis connection for ordinary commands.

### Pub/Sub channels

| Channel | Purpose |
|---|---|
| `rooms:events` | Cross-instance room and participant events |
| `rooms:audio` | Cross-instance audio events and binary audio chunks |

### Shared state and atomic operations

Room and participant data are stored in Redis so all backend instances can access the same state.

Lua scripts are used for critical participant state changes such as joining, removing, and cleaning up disconnected participants. Redis executes each Lua script atomically, preventing other Redis commands from interleaving with that script's operations.

### Startup order

The backend initializes Redis before starting the HTTP server:

1. Connect Redis command, publisher, and subscriber clients.
2. Subscribe to the required Pub/Sub channels.
3. Initialize the Audio Socket handlers.
4. Start listening for HTTP and WebSocket connections.

This prevents the backend from accepting application traffic before its Redis messaging layer is ready.

---

## AWS Infrastructure

The Terraform configuration provisions the project's AWS resources.

| Component | Configuration |
|---|---|
| Compute | ECS Fargate service |
| Desired task count | 2 |
| Container port | 8000 |
| Container image | One image stored in ECR and used by both tasks |
| Load balancer | Public Application Load Balancer |
| ALB listener | HTTP port 80 |
| Target group | IP target type, HTTP port 8000 |
| Health check | `/health` |
| Shared state / Pub/Sub | Amazon ElastiCache, Redis-compatible engine |
| Redis node | `cache.t3.micro`, one node for the test setup |
| Logs | CloudWatch Logs |
| Infrastructure as Code | Terraform |

### Networking and security

- The project reuses an existing default VPC and selected public subnets.
- The ALB accepts inbound HTTP traffic on port `80`.
- ECS tasks accept inbound application traffic on port `8000` from the ALB security group.
- Redis accepts inbound traffic on port `6379` from the ECS security group.
- ECS tasks use public IP assignment in this temporary test setup to pull images and reach required AWS/public endpoints without a NAT Gateway.
- Redis is not configured for public access.
- The current test setup uses HTTP, not HTTPS. Do not use it as-is for a production deployment carrying sensitive traffic.

### ALB stickiness

Stickiness is disabled in the baseline configuration.

The two WebSocket connections are independent requests, so the Room Socket and Audio Socket can be routed to different ECS tasks. This is intentional for testing the distributed coordination design.

Redis shared state and Pub/Sub allow the application to work across backend instances without relying on both sockets being pinned to one task.

---

## AWS Deployment

> Deploying AWS infrastructure can create ongoing charges. Review the Terraform plan before applying, and destroy temporary resources when testing is complete.

The ECR repository must exist before Docker can push an image to it. Since Terraform manages this repository, the first deployment uses a small targeted apply to create ECR before building and pushing the image. The regular full Terraform apply then creates the remaining infrastructure.

### 1. Configure AWS CLI

Check the active identity:

```bash
aws sts get-caller-identity --profile flexi-test
```

Confirm the region:

```bash
aws configure get region --profile flexi-test
```

The project configuration uses `us-east-1` and the `flexi-test` profile by default. Change these values if deploying into another account or region.

### 2. Initialize and validate Terraform

From the repository root:

```bash
cd terraform
terraform init
terraform fmt -recursive
terraform validate
```

### 3. Create the ECR repository

Run this step for the first deployment, before pushing the Docker image:

```bash
terraform apply -target=aws_ecr_repository.backend
```

Review the targeted plan and confirm the repository being created. This targeted apply is only a bootstrap step to create the ECR repository; it is not a replacement for the full Terraform deployment.

If the ECR repository already exists and is managed by this Terraform state, you do not need to repeat this bootstrap step.

### 4. Build the backend Docker image

Return to the repository root:

```bash
cd ..
docker build -t realtime-audio-room .
```

### 5. Authenticate to ECR

Replace the account ID if using a different AWS account:

```bash
aws ecr get-login-password \
  --region us-east-1 \
  --profile flexi-test \
  | docker login \
      --username AWS \
      --password-stdin <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com
```

### 6. Tag and push the image

```bash
docker tag realtime-audio-room:latest \
  <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/realtime-audio-room:latest
```

```bash
docker push \
  <AWS_ACCOUNT_ID>.dkr.ecr.us-east-1.amazonaws.com/realtime-audio-room:latest
```

Make sure the image tag in Terraform (`ecr_image_tag`) matches the tag pushed to ECR.

### 7. Review and apply the full Terraform configuration

Return to the Terraform directory:

```bash
cd terraform
terraform plan
```

Review the plan carefully. Confirm that it only creates or updates the intended project resources. In particular, verify that it does not plan to replace or delete shared resources such as the existing VPC, subnets, or unrelated ECR repositories.

Apply the full configuration:

```bash
terraform apply
```

Review the final plan and type `yes` only after confirming the resources and expected changes.

### 8. Get deployment outputs

```bash
terraform output
```

Use the ALB DNS output as the application backend hostname. The frontend can then be opened with:

```text
http://localhost:5500/?backend=aws
```

If the ALB DNS name changes, update the frontend configuration.

### 9. Verify ECS tasks and logs

In the AWS Console, check:

- ECS cluster.
- ECS service desired/running task count.
- Both task health and status.
- Target group target health.
- CloudWatch log stream for each backend task.
- ElastiCache connectivity.

The service should reach two running tasks for the configured test deployment.

---

## Test Scenarios

The scenarios below are manual integration tests. They validate real browser-to-backend WebSocket connections and cross-instance communication.

### Test environment

For the multi-instance tests:

- Deploy two ECS Fargate tasks.
- Confirm both tasks are running and healthy.
- Confirm both tasks can connect to Redis.
- Serve the frontend locally from the repository root:

  ```bash
  cd frontend
  python -m http.server 5500
  ```

- Open two separate browser windows or profiles.
- Use the direct task URL to connect each browser to a different ECS task.

Example:

```text
Browser A: http://localhost:5500/?host=<TASK_1_PUBLIC_IP>
Browser B: http://localhost:5500/?host=<TASK_2_PUBLIC_IP>
```

Use the current task public IPs from the ECS task details. Do not rely on previously used IPs.

### Scenario 1 — Backend health

**Goal:** Verify that each backend task is running and can reach Redis.

**Steps:**

1. Find the public IP of each ECS task.
2. Open the health endpoint for Task 1:

   ```text
   http://<TASK_1_PUBLIC_IP>:8000/health
   ```

3. Repeat for Task 2:

   ```text
   http://<TASK_2_PUBLIC_IP>:8000/health
   ```

**Expected result:**

- Both endpoints return a successful health response.
- The response reports Redis as connected.

**Observed result:** Passed on both ECS tasks during the AWS integration test.

### Scenario 2 — Cross-instance room membership and text messaging

**Goal:** Verify that users connected to different ECS tasks share the same room state and can exchange messages.

**Steps:**

1. Open Browser A using Task 1's direct URL.
2. Open Browser B using Task 2's direct URL.
3. Create a room from Browser A.
4. Join that room from Browser B.
5. Verify that both clients see the room participants.
6. Send a text message from Browser A.
7. Verify that Browser B receives it.
8. Send a reply from Browser B and verify that Browser A receives it.

**Expected result:**

- Both users appear in the same room.
- Participant updates are visible across instances.
- Messages are delivered to clients connected to the other task.

**Observed result:** Passed. The two browsers connected to different task IPs and successfully exchanged room events and text messages.

### Scenario 3 — Cross-instance audio delivery

**Goal:** Verify that audio chunks can travel between clients connected to different ECS tasks.

**Steps:**

1. Keep Browser A connected to Task 1 and Browser B connected to Task 2.
2. Join both clients to the same room.
3. Confirm that both Audio Sockets are connected.
4. Start recording from Browser A.
5. Speak into the microphone and stop recording when appropriate.
6. Verify that Browser B receives and plays the audio.
7. Repeat in the opposite direction.

**Expected result:**

- Audio data is delivered across backend instances.
- The receiving browser can reconstruct and play the received audio.

**Observed result:** Cross-instance audio transmission and playback were confirmed during AWS testing. Record the reverse-direction result separately if it has not been explicitly checked in the current test run.

### Scenario 4 — Multiple listeners

**Goal:** Verify that one sender can deliver audio to more than one participant in the same room.

**Steps:**

1. Connect three browser clients to the same room.
2. Preferably distribute the clients across both backend tasks.
3. Start an audio recording from one client.
4. Verify that the other two clients receive and play it.

**Expected result:**

- Both listeners receive the audio.
- The sender does not need a separate one-to-one connection for each listener.

**Observed result:** Passed. The third listener / multiple-listener test succeeded.

### Scenario 5 — Independent Audio Socket reconnection

**Goal:** Verify that the Audio Socket can reconnect independently from the Room Socket.

**Steps:**

1. Connect a client to a room.
2. Confirm that both Room Socket and Audio Socket are connected.
3. Disconnect or interrupt only the Audio Socket.
4. Keep the Room Socket connected.
5. Allow the Audio Socket to reconnect.
6. Send audio again and verify that other participants receive it.

**Expected result:**

- The Room Socket remains connected.
- The Audio Socket reconnects independently.
- Audio delivery works again after reconnection.

**Observed result:** Passed during AWS testing.

### Scenario 6 — ALB integration

**Goal:** Verify that the application works through the public Application Load Balancer rather than direct task IPs.

**Steps:**

1. Confirm that both ECS tasks are healthy in the target group.
2. Open the frontend using ALB mode:

   ```text
   http://localhost:5500/?backend=aws
   ```

3. Open a second browser using the same URL.
4. Create and join a room.
5. Exchange text messages.
6. Test audio delivery.
7. In browser DevTools, open **Network → WS**.
8. Inspect the Room Socket and Audio Socket requests.

**Expected result:**

- WebSocket requests successfully upgrade to `101 Switching Protocols`.
- The application can create/join rooms and exchange messages/audio through the ALB.

**Observed result:** Passed. Both WebSocket endpoints successfully connected through the ALB, and the ALB integration test succeeded.

### Scenario 7 — Reconnection after a Room Socket disconnect

**Goal:** Verify the participant reconnection grace period and room-state recovery.

**Steps:**

1. Connect two clients to the same room.
2. Disconnect one client's Room Socket temporarily.
3. Reconnect it within the configured grace period.
4. Verify that the participant is restored and room state is synchronized.
5. Repeat after the grace period if permanent-disconnect behavior needs to be checked.

**Expected result:**

- A reconnect within the grace period restores the participant session according to the room implementation.
- A disconnect that is not recovered within the grace period is cleaned up.

**Status:** The reconnect flow was exercised during earlier local multi-instance testing. Repeat this scenario against AWS if AWS-specific recovery evidence is required.

### Test results summary

| Scenario | Result |
|---|---|
| Health check on both ECS tasks | Passed |
| Cross-instance room membership | Passed |
| Cross-instance text messaging | Passed |
| Cross-instance audio delivery | Passed |
| Multiple listeners | Passed |
| Independent Audio Socket reconnect | Passed |
| ALB WebSocket integration | Passed |
| Room Socket reconnect on AWS | Not confirmed in the latest AWS run |
| Load / stress testing | Not performed |

---

## Health Check and Troubleshooting

### Health endpoint

```text
GET /health
```

The endpoint checks Redis connectivity. A healthy response indicates that the backend is running and Redis is reachable.

If Redis is unavailable, the endpoint returns an unhealthy response (HTTP 503).

### WebSocket connection fails

Check the following:

1. Is the backend process/container running?
2. Is the frontend using the correct host and port?
3. Are the WebSocket URLs correct?
4. Is the relevant security group allowing traffic?
5. For AWS, are the ALB target group targets healthy?
6. Does the ALB listener forward to the correct target group?
7. Are you using `ws://` with the current HTTP setup? If HTTPS is introduced later, the frontend should use `wss://`.

In browser DevTools:

1. Open **Network**.
2. Select **WS**.
3. Select the relevant WebSocket request.
4. Inspect the request URL and status.
5. A successful WebSocket upgrade returns `101 Switching Protocols`.

### Redis connection fails

Check:

- Redis is running.
- `REDIS_URL` is correct.
- The backend can reach the Redis host and port.
- The Redis security group allows inbound port `6379` from the ECS security group.
- Redis initialization and Pub/Sub subscription logs are successful.

### Cross-instance messages are not delivered

Check:

- Both backend tasks use the same Redis endpoint.
- Both tasks have connected subscriber clients.
- Both tasks subscribed to the expected channels.
- The publisher is publishing to the expected channel.
- The task logs do not show Redis connection or subscription errors.

### Audio is not received

Check:

- Both users are in the same room.
- The sender's and receiver's Audio Sockets are connected.
- The browser has microphone permission.
- The browser supports MediaRecorder and the selected recording format.
- The backend logs show audio connection and message handling.
- Redis Pub/Sub audio channel communication is working when clients are on different instances.

---

## Cleanup

AWS resources such as ECS Fargate tasks, the Application Load Balancer, and ElastiCache can incur ongoing charges.

When the AWS test environment is no longer needed, destroy the project-managed infrastructure:

```bash
cd terraform
terraform plan -destroy
```

Review the destroy plan carefully before running:

```bash
terraform destroy
```

### Important ECR note

The ECR repository may still contain the Docker image. Terraform can fail to delete a non-empty ECR repository during destroy.

If the image is intended to be retained for a future deployment, preserve the repository/image and handle the ECR resource separately. Do not delete unrelated repositories such as an existing shared backend repository.

The Terraform configuration references an existing VPC and subnets through data sources. These shared networking resources are not project-owned resources and should not be deleted as part of this project's cleanup.
