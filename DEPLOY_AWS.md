# Deploying to AWS

This assumes you have an AWS account and the AWS CLI configured
(`aws configure`).

## 1. Database — RDS PostgreSQL

```bash
aws rds create-db-instance \
  --db-instance-identifier heart-agent-db \
  --db-instance-class db.t4g.micro \
  --engine postgres \
  --master-username postgres \
  --master-user-password '<choose a strong password>' \
  --allocated-storage 20 \
  --publicly-accessible false
```

Once it's available, note the endpoint (`aws rds describe-db-instances`).
You'll only allow inbound access from your Elastic Beanstalk security
group, not the public internet.

Then create the database and tables:
```bash
psql -h <rds-endpoint> -U postgres -c "CREATE DATABASE heart_agent;"
# tables are auto-created on first app startup via init_db()
```

## 2. Secrets — AWS Secrets Manager

Store everything sensitive here instead of in a `.env` file:

```bash
aws secretsmanager create-secret --name heart-agent/anthropic-key \
  --secret-string '{"ANTHROPIC_API_KEY":"sk-ant-..."}'

aws secretsmanager create-secret --name heart-agent/db \
  --secret-string '{"PGHOST":"<rds-endpoint>","PGUSER":"postgres","PGPASSWORD":"...","PGDATABASE":"heart_agent","PGPORT":"5432"}'

aws secretsmanager create-secret --name heart-agent/smtp \
  --secret-string '{"SMTP_SENDER_EMAIL":"...","SMTP_SENDER_PASSWORD":"...","ALERT_RECIPIENT_EMAIL":"...","SMTP_SERVER":"smtp.gmail.com","SMTP_PORT":"587"}'
```

Elastic Beanstalk can pull these in as environment variables via its
configuration, or the app can call `boto3` to fetch them at startup —
for a portfolio project, injecting them as EB environment properties is
simplest.

## 3. Backend — Elastic Beanstalk

```bash
cd backend
pip install awsebcli --break-system-packages
eb init -p python-3.12 heart-agent-backend --region us-east-1
eb create heart-agent-env --envvars \
  PGHOST=<rds-endpoint>,PGUSER=postgres,PGPASSWORD=...,PGDATABASE=heart_agent,PGPORT=5432,\
ANTHROPIC_API_KEY=...,SMTP_SERVER=smtp.gmail.com,SMTP_PORT=587,\
SMTP_SENDER_EMAIL=...,SMTP_SENDER_PASSWORD=...,ALERT_RECIPIENT_EMAIL=...
```

Elastic Beanstalk needs a small entry point tweak — add a
`backend/application.py`:
```python
from app import app as application
```
(gunicorn/EB looks for `application` by convention.)

Deploy updates with `eb deploy`. Get the URL with `eb status`.

## 4. Frontend — S3 + CloudFront

```bash
cd frontend
npm run build   # outputs to dist/

aws s3 mb s3://heart-agent-frontend
aws s3 sync dist/ s3://heart-agent-frontend --acl public-read

aws cloudfront create-distribution \
  --origin-domain-name heart-agent-frontend.s3.amazonaws.com \
  --default-root-object index.html
```

Before building, point the frontend at your deployed API instead of the
local Vite proxy — set in `frontend/.env.production`:
```
VITE_API_BASE=https://<your-eb-url>
```
and update `fetch('/api/...')` calls in `App.jsx` to
`fetch(\`${import.meta.env.VITE_API_BASE}/api/...\`)`.

## 5. Lock down CORS

In `backend/app.py`, restrict `CORS(app)` to your actual CloudFront
domain once deployed, rather than allowing all origins:
```python
CORS(app, origins=["https://your-cloudfront-domain.cloudfront.net"])
```

## Cost note

RDS `db.t4g.micro` + EB `t3.micro` + minimal S3/CloudFront usage stays
within or close to AWS free-tier limits for a portfolio demo — but set a
billing alarm regardless, since Claude API usage is billed separately
per token.
