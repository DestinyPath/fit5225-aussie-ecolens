# Infrastructure

Cloud deployment configuration for Aussie EcoLens.

Suggested cloud split:

- `aws/`: Cognito, S3, Lambda, API Gateway, SNS, IAM, and any required AWS resources.
- `gcp/`: secondary cloud resources such as Cloud Functions, Cloud Storage, or a database service.

AWS Cognito is required for authentication and authorization. Keep all pages and protected APIs behind Cognito-issued tokens.

Do not commit credentials, access keys, private config files, or generated state files.
