variable "aws_region" {
  description = "AWS region for all project resources"
  type        = string
  default     = "us-east-1"
}

variable "aws_profile" {
  description = "AWS CLI profile used by Terraform"
  type        = string
  default     = "flexi-test"
}

variable "project_name" {
  description = "Project name used for resource naming"
  type        = string
  default     = "realtime-audio-room"
}

variable "environment" {
  description = "Deployment environment"
  type        = string
  default     = "test"
}

variable "vpc_id" {
  description = "Existing default VPC ID"
  type        = string
  default     = "vpc-070deebce9dbf1d1c"
}

variable "public_subnet_ids" {
  description = "Existing public subnet IDs in at least two Availability Zones"
  type        = list(string)

  default = [
    "subnet-031ff1c7d54d6beb9",
    "subnet-0230fceecc68a6a29"
  ]
}

variable "container_port" {
  description = "Backend application container port"
  type        = number
  default     = 8000
}

variable "desired_count" {
  description = "Number of ECS tasks"
  type        = number
  default     = 2
}

variable "ecr_image_tag" {
  description = "Docker image tag deployed to ECS"
  type        = string
  default     = "latest"
}

variable "redis_node_type" {
  description = "ElastiCache Redis node instance type"
  type        = string
  default     = "cache.t3.micro"
}

variable "redis_port" {
  description = "Redis port"
  type        = number
  default     = 6379
}

variable "iam_role_prefix" {
  description = "IAM role name prefix allowed by the deployment policy"
  type        = string
  default     = "realtime-audio-test"
}