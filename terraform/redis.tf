resource "aws_elasticache_subnet_group" "redis" {
  name        = "${local.name_prefix}-redis-subnet-group"
  description = "Subnet group for the Redis cache"

  subnet_ids = var.public_subnet_ids

  tags = merge(local.common_tags, {
    Name = "${local.name_prefix}-redis-subnet-group"
  })
}

resource "aws_elasticache_cluster" "redis" {
  cluster_id = "${local.name_prefix}-redis"

  engine         = "redis"
  engine_version = "7.1"
  node_type      = var.redis_node_type

  num_cache_nodes = 1
  port            = var.redis_port

  subnet_group_name  = aws_elasticache_subnet_group.redis.name
  security_group_ids = [aws_security_group.redis.id]

  apply_immediately = true

  tags = merge(local.common_tags, {
    Name = "${local.name_prefix}-redis"
  })
}