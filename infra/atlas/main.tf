terraform {
  required_version = ">= 1.6, < 2.0"
  required_providers {
    mongodbatlas = {
      source  = "mongodb/mongodbatlas"
      version = "~> 2.0"
    }
  }
}

variable "project_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9a-f]{24}$", var.project_id))
    error_message = "Enter the Atlas project ID."
  }
}

variable "region" {
  type        = string
  description = "Atlas AWS region near the API."
}

variable "cluster_name" {
  type    = string
  default = "localkart-production"
}

variable "api_egress" {
  type        = set(string)
  description = "Only the Render service's outbound IPv4 networks."
  validation {
    condition     = length(var.api_egress) > 0 && alltrue([for block in var.api_egress : can(cidrnetmask(block)) && can(regex("/(2[4-9]|3[0-2])$", block))])
    error_message = "Specify trusted IPv4 networks of /24 or narrower."
  }
}

resource "mongodbatlas_project_ip_access_list" "api" {
  for_each   = var.api_egress
  project_id = var.project_id
  cidr_block = each.value
  comment    = "LocalKart API egress"
}

resource "mongodbatlas_advanced_cluster" "market" {
  project_id                     = var.project_id
  name                           = var.cluster_name
  cluster_type                   = "REPLICASET"
  backup_enabled                 = true
  termination_protection_enabled = true
  replication_specs = [{
    region_configs = [{
      provider_name = "AWS"
      region_name   = var.region
      priority      = 7
      electable_specs = {
        instance_size = "M10"
        node_count    = 3
      }
    }]
  }]
  lifecycle {
    prevent_destroy = true
  }
}

resource "mongodbatlas_cloud_backup_schedule" "market" {
  project_id               = mongodbatlas_advanced_cluster.market.project_id
  cluster_name             = mongodbatlas_advanced_cluster.market.name
  reference_hour_of_day    = 2
  reference_minute_of_hour = 0
  policy_item_daily {
    frequency_interval = 1
    retention_unit     = "days"
    retention_value    = 7
  }
  policy_item_weekly {
    frequency_interval = 1
    retention_unit     = "weeks"
    retention_value    = 4
  }
  lifecycle {
    prevent_destroy = true
  }
}
