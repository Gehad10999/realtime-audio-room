data "aws_vpc" "existing" {
  id = var.vpc_id
}

data "aws_subnet" "selected" {
  for_each = toset(var.public_subnet_ids)

  id = each.value
}

locals {
  name_prefix = "${var.project_name}-${var.environment}"

  common_tags = {
    Project     = var.project_name
    Environment = var.environment
    ManagedBy   = "Terraform"
  }

  availability_zones = toset([
    for subnet in data.aws_subnet.selected : subnet.availability_zone
  ])
}