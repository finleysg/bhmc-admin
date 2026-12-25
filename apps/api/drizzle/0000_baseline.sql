-- The live schema as Django's migrations left it (through core.0028_alert_subscription), including
-- tables only Django uses. A database Django built never runs this file: src/database/migrate.ts
-- records it as applied. It builds new databases, such as the integration tests'.
SET FOREIGN_KEY_CHECKS = 0;
--> statement-breakpoint
CREATE TABLE `auth_group` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `auth_group_permissions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `permission_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_group_permissions_group_id_permission_id_0cd325b0_uniq` (`group_id`,`permission_id`),
  KEY `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` (`permission_id`),
  CONSTRAINT `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` FOREIGN KEY (`permission_id`) REFERENCES `auth_permission` (`id`),
  CONSTRAINT `auth_group_permissions_group_id_b120cbf9_fk_auth_group_id` FOREIGN KEY (`group_id`) REFERENCES `auth_group` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `auth_permission` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `content_type_id` int NOT NULL,
  `codename` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_permission_content_type_id_codename_01ab375a_uniq` (`content_type_id`,`codename`),
  CONSTRAINT `auth_permission_content_type_id_2f476e4b_fk_django_co` FOREIGN KEY (`content_type_id`) REFERENCES `django_content_type` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `auth_user` (
  `id` int NOT NULL AUTO_INCREMENT,
  `password` varchar(128) NOT NULL,
  `last_login` datetime(6) DEFAULT NULL,
  `is_superuser` tinyint(1) NOT NULL,
  `username` varchar(150) NOT NULL,
  `first_name` varchar(150) NOT NULL,
  `last_name` varchar(150) NOT NULL,
  `email` varchar(254) NOT NULL,
  `is_staff` tinyint(1) NOT NULL,
  `is_active` tinyint(1) NOT NULL,
  `date_joined` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `auth_user_groups` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `group_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_user_groups_user_id_group_id_94350c0c_uniq` (`user_id`,`group_id`),
  KEY `auth_user_groups_group_id_97559544_fk_auth_group_id` (`group_id`),
  CONSTRAINT `auth_user_groups_group_id_97559544_fk_auth_group_id` FOREIGN KEY (`group_id`) REFERENCES `auth_group` (`id`),
  CONSTRAINT `auth_user_groups_user_id_6a12ed8b_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `auth_user_user_permissions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `user_id` int NOT NULL,
  `permission_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_user_user_permissions_user_id_permission_id_14a6b632_uniq` (`user_id`,`permission_id`),
  KEY `auth_user_user_permi_permission_id_1fbb5f2c_fk_auth_perm` (`permission_id`),
  CONSTRAINT `auth_user_user_permi_permission_id_1fbb5f2c_fk_auth_perm` FOREIGN KEY (`permission_id`) REFERENCES `auth_permission` (`id`),
  CONSTRAINT `auth_user_user_permissions_user_id_a95ead1b_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `authtoken_token` (
  `key` varchar(40) NOT NULL,
  `created` datetime(6) NOT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`key`),
  UNIQUE KEY `user_id` (`user_id`),
  CONSTRAINT `authtoken_token_user_id_35299eff_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `content_historicalpagecontent` (
  `id` int NOT NULL,
  `key` varchar(20) NOT NULL,
  `title` varchar(120) DEFAULT NULL,
  `content` longtext NOT NULL,
  `history_id` int NOT NULL AUTO_INCREMENT,
  `history_date` datetime(6) NOT NULL,
  `history_change_reason` varchar(100) DEFAULT NULL,
  `history_type` varchar(1) NOT NULL,
  `history_user_id` int DEFAULT NULL,
  PRIMARY KEY (`history_id`),
  KEY `content_historicalpa_history_user_id_7598df33_fk_auth_user` (`history_user_id`),
  KEY `content_historicalpagecontent_id_141f1b39` (`id`),
  KEY `content_historicalpagecontent_history_date_aeb23e0a` (`history_date`),
  CONSTRAINT `content_historicalpa_history_user_id_7598df33_fk_auth_user` FOREIGN KEY (`history_user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `content_pagecontent` (
  `id` int NOT NULL AUTO_INCREMENT,
  `key` varchar(20) NOT NULL,
  `title` varchar(120) DEFAULT NULL,
  `content` longtext NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `content_tag` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(40) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_ace` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `hole_name` varchar(30) NOT NULL,
  `player_id` int NOT NULL,
  `shot_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `core_ace_player_id_4dfb342b_fk_register_player_id` (`player_id`),
  CONSTRAINT `core_ace_player_id_4dfb342b_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_adminauditentry` (
  `id` int NOT NULL AUTO_INCREMENT,
  `created_at` datetime(6) NOT NULL,
  `client` varchar(3) NOT NULL,
  `operation` varchar(60) NOT NULL,
  `entity_type` varchar(30) NOT NULL,
  `entity_id` int NOT NULL,
  `changes` json NOT NULL,
  `actor_id` int NOT NULL,
  `event_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `core_adminauditentry_actor_id_753cbac6_fk_auth_user_id` (`actor_id`),
  KEY `core_adminauditentry_event_id_92eb76f6_fk_events_event_id` (`event_id`),
  KEY `audit_entity_idx` (`entity_type`,`entity_id`),
  KEY `audit_created_idx` (`created_at`),
  CONSTRAINT `core_adminauditentry_actor_id_753cbac6_fk_auth_user_id` FOREIGN KEY (`actor_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_adminauditentry_event_id_92eb76f6_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_adminsetting` (
  `id` int NOT NULL AUTO_INCREMENT,
  `key` varchar(60) NOT NULL,
  `value` json NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  `updated_by_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `key` (`key`),
  KEY `core_adminsetting_updated_by_id_35a2f5ca_fk_auth_user_id` (`updated_by_id`),
  CONSTRAINT `core_adminsetting_updated_by_id_35a2f5ca_fk_auth_user_id` FOREIGN KEY (`updated_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_alertsubscription` (
  `id` int NOT NULL AUTO_INCREMENT,
  `alert` varchar(40) NOT NULL,
  `subscribed_at` datetime(6) NOT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `alert_subscription_unique` (`user_id`,`alert`),
  CONSTRAINT `core_alertsubscription_user_id_2744a3f6_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_boardmember` (
  `id` int NOT NULL AUTO_INCREMENT,
  `role` varchar(40) NOT NULL,
  `term_expires` int NOT NULL,
  `player_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `core_boardmember_player_id_03458565_fk_register_player_id` (`player_id`),
  CONSTRAINT `core_boardmember_player_id_03458565_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_golfgeniusintegrationlog` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action_name` varchar(20) NOT NULL,
  `action_date` datetime(6) NOT NULL,
  `is_successful` tinyint(1) NOT NULL,
  `details` longtext,
  `event_id` int NOT NULL,
  `run_id` varchar(36) DEFAULT NULL,
  `status` varchar(10) NOT NULL,
  `progress` json DEFAULT NULL,
  `finished_at` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `run_id` (`run_id`),
  KEY `core_golfgeniusinteg_event_id_b2fb6d07_fk_events_ev` (`event_id`),
  CONSTRAINT `core_golfgeniusinteg_event_id_b2fb6d07_fk_events_ev` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfile` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `updated_at` datetime(6) NOT NULL,
  `deleted_at` datetime(6) DEFAULT NULL,
  `deleted_batch_id` varchar(36) DEFAULT NULL,
  `created_by_id` int NOT NULL,
  `deleted_by_id` int DEFAULT NULL,
  `updated_by_id` int NOT NULL,
  `current_version_id` int DEFAULT NULL,
  `folder_id` int DEFAULT NULL,
  `live_folder_key` int GENERATED ALWAYS AS (coalesce(`folder_id`,0)) VIRTUAL,
  `live_name_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (if((`deleted_at` is null),lower(`name`),NULL)) VIRTUAL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `library_file_live_name` (`live_folder_key`,`live_name_key`),
  KEY `core_libraryfile_current_version_id_4425a599_fk_core_libr` (`current_version_id`),
  KEY `core_libraryfile_folder_id_f0480f6c_fk_core_libraryfolder_id` (`folder_id`),
  KEY `core_libraryfile_created_by_id_1c4d0dee_fk_auth_user_id` (`created_by_id`),
  KEY `core_libraryfile_deleted_by_id_f153581e_fk_auth_user_id` (`deleted_by_id`),
  KEY `core_libraryfile_updated_by_id_fb912d7c_fk_auth_user_id` (`updated_by_id`),
  KEY `core_libraryfile_deleted_batch_id_214ecd04` (`deleted_batch_id`),
  FULLTEXT KEY `library_file_name_ft` (`name`),
  CONSTRAINT `core_libraryfile_created_by_id_1c4d0dee_fk_auth_user_id` FOREIGN KEY (`created_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_libraryfile_current_version_id_4425a599_fk_core_libr` FOREIGN KEY (`current_version_id`) REFERENCES `core_libraryfileversion` (`id`),
  CONSTRAINT `core_libraryfile_deleted_by_id_f153581e_fk_auth_user_id` FOREIGN KEY (`deleted_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_libraryfile_folder_id_f0480f6c_fk_core_libraryfolder_id` FOREIGN KEY (`folder_id`) REFERENCES `core_libraryfolder` (`id`),
  CONSTRAINT `core_libraryfile_updated_by_id_fb912d7c_fk_auth_user_id` FOREIGN KEY (`updated_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfiletag` (
  `id` int NOT NULL AUTO_INCREMENT,
  `file_id` int NOT NULL,
  `tag_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `library_file_tag_unique` (`file_id`,`tag_id`),
  KEY `core_libraryfiletag_tag_id_dc508a36_fk_core_librarytag_id` (`tag_id`),
  CONSTRAINT `core_libraryfiletag_file_id_37157900_fk_core_libraryfile_id` FOREIGN KEY (`file_id`) REFERENCES `core_libraryfile` (`id`),
  CONSTRAINT `core_libraryfiletag_tag_id_dc508a36_fk_core_librarytag_id` FOREIGN KEY (`tag_id`) REFERENCES `core_librarytag` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfiletext` (
  `id` int NOT NULL AUTO_INCREMENT,
  `body` mediumtext NOT NULL,
  `version_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `version_id` (`version_id`),
  FULLTEXT KEY `library_file_text_ft` (`body`),
  CONSTRAINT `core_libraryfiletext_version_id_624fec5a_fk_core_libr` FOREIGN KEY (`version_id`) REFERENCES `core_libraryfileversion` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfileversion` (
  `id` int NOT NULL AUTO_INCREMENT,
  `version` int unsigned NOT NULL,
  `storage_key` varchar(100) NOT NULL,
  `original_filename` varchar(255) NOT NULL,
  `content_type` varchar(100) NOT NULL,
  `size` int unsigned NOT NULL,
  `sha256` varchar(64) NOT NULL,
  `uploaded_at` datetime(6) NOT NULL,
  `file_id` int NOT NULL,
  `restored_from_version_id` int DEFAULT NULL,
  `uploaded_by_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `library_file_version_unique` (`file_id`,`version`),
  KEY `core_libraryfilevers_restored_from_versio_52e5e216_fk_core_libr` (`restored_from_version_id`),
  KEY `core_libraryfileversion_uploaded_by_id_b54925f7_fk_auth_user_id` (`uploaded_by_id`),
  KEY `core_libraryfileversion_storage_key_f2d1751d` (`storage_key`),
  CONSTRAINT `core_libraryfilevers_restored_from_versio_52e5e216_fk_core_libr` FOREIGN KEY (`restored_from_version_id`) REFERENCES `core_libraryfileversion` (`id`),
  CONSTRAINT `core_libraryfileversion_file_id_4dfcb3e3_fk_core_libraryfile_id` FOREIGN KEY (`file_id`) REFERENCES `core_libraryfile` (`id`),
  CONSTRAINT `core_libraryfileversion_uploaded_by_id_b54925f7_fk_auth_user_id` FOREIGN KEY (`uploaded_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_libraryfileversion_chk_1` CHECK ((`version` >= 0)),
  CONSTRAINT `core_libraryfileversion_chk_2` CHECK ((`size` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfolder` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `restricted` tinyint(1) NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `deleted_at` datetime(6) DEFAULT NULL,
  `deleted_batch_id` varchar(36) DEFAULT NULL,
  `created_by_id` int NOT NULL,
  `deleted_by_id` int DEFAULT NULL,
  `parent_id` int DEFAULT NULL,
  `live_parent_key` int GENERATED ALWAYS AS (coalesce(`parent_id`,0)) VIRTUAL,
  `live_name_key` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin GENERATED ALWAYS AS (if((`deleted_at` is null),lower(`name`),NULL)) VIRTUAL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `library_folder_live_name` (`live_parent_key`,`live_name_key`),
  KEY `core_libraryfolder_created_by_id_ab3cf273_fk_auth_user_id` (`created_by_id`),
  KEY `core_libraryfolder_deleted_by_id_99dfb53e_fk_auth_user_id` (`deleted_by_id`),
  KEY `core_libraryfolder_parent_id_db17bc1e_fk_core_libraryfolder_id` (`parent_id`),
  KEY `core_libraryfolder_deleted_batch_id_d18dfa18` (`deleted_batch_id`),
  CONSTRAINT `core_libraryfolder_created_by_id_ab3cf273_fk_auth_user_id` FOREIGN KEY (`created_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_libraryfolder_deleted_by_id_99dfb53e_fk_auth_user_id` FOREIGN KEY (`deleted_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_libraryfolder_parent_id_db17bc1e_fk_core_libraryfolder_id` FOREIGN KEY (`parent_id`) REFERENCES `core_libraryfolder` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_libraryfolderrole` (
  `id` int NOT NULL AUTO_INCREMENT,
  `folder_id` int NOT NULL,
  `group_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `library_folder_role_unique` (`folder_id`,`group_id`),
  KEY `core_libraryfolderrole_group_id_84164093_fk_auth_group_id` (`group_id`),
  CONSTRAINT `core_libraryfolderro_folder_id_8374cda2_fk_core_libr` FOREIGN KEY (`folder_id`) REFERENCES `core_libraryfolder` (`id`),
  CONSTRAINT `core_libraryfolderrole_group_id_84164093_fk_auth_group_id` FOREIGN KEY (`group_id`) REFERENCES `auth_group` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_librarypublication` (
  `id` int NOT NULL AUTO_INCREMENT,
  `document_type` varchar(1) NOT NULL,
  `title` varchar(120) NOT NULL,
  `published_at` datetime(6) NOT NULL,
  `event_id` int DEFAULT NULL,
  `file_id` int NOT NULL,
  `published_by_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `file_id` (`file_id`),
  KEY `core_librarypublication_event_id_8ecab40c_fk_events_event_id` (`event_id`),
  KEY `core_librarypublication_published_by_id_1f70918f_fk_auth_user_id` (`published_by_id`),
  CONSTRAINT `core_librarypublication_event_id_8ecab40c_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `core_librarypublication_file_id_87b9ad69_fk_core_libraryfile_id` FOREIGN KEY (`file_id`) REFERENCES `core_libraryfile` (`id`),
  CONSTRAINT `core_librarypublication_published_by_id_1f70918f_fk_auth_user_id` FOREIGN KEY (`published_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_librarytag` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `created_by_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`),
  KEY `core_librarytag_created_by_id_a98ce233_fk_auth_user_id` (`created_by_id`),
  CONSTRAINT `core_librarytag_created_by_id_a98ce233_fk_auth_user_id` FOREIGN KEY (`created_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_lowscore` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `course_name` varchar(40) NOT NULL,
  `score` int NOT NULL,
  `player_id` int NOT NULL,
  `is_net` tinyint(1) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `core_lowscore_player_id_d6601317_fk_register_player_id` (`player_id`),
  CONSTRAINT `core_lowscore_player_id_d6601317_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_majorchampion` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `event_name` varchar(60) NOT NULL,
  `flight` varchar(30) NOT NULL,
  `score` int NOT NULL,
  `player_id` int NOT NULL,
  `is_net` tinyint(1) NOT NULL,
  `event_id` int DEFAULT NULL,
  `team_id` varchar(8) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `core_majorchampion_player_id_b4f931c4_fk_register_player_id` (`player_id`),
  KEY `core_majorchampion_event_id_be93e64b_fk_events_event_id` (`event_id`),
  CONSTRAINT `core_majorchampion_event_id_be93e64b_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `core_majorchampion_player_id_b4f931c4_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_oauthauthorizationcode` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code_hash` varchar(64) NOT NULL,
  `code_challenge` varchar(128) NOT NULL,
  `redirect_uri` varchar(500) NOT NULL,
  `resource` varchar(500) NOT NULL,
  `expires_at` datetime(6) NOT NULL,
  `used_at` datetime(6) DEFAULT NULL,
  `user_id` int NOT NULL,
  `client_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code_hash` (`code_hash`),
  KEY `core_oauthauthorizationcode_user_id_91272b39_fk_auth_user_id` (`user_id`),
  KEY `core_oauthauthorizat_client_id_2ea78368_fk_core_oaut` (`client_id`),
  CONSTRAINT `core_oauthauthorizat_client_id_2ea78368_fk_core_oaut` FOREIGN KEY (`client_id`) REFERENCES `core_oauthclient` (`id`),
  CONSTRAINT `core_oauthauthorizationcode_user_id_91272b39_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_oauthclient` (
  `id` int NOT NULL AUTO_INCREMENT,
  `client_id` varchar(64) NOT NULL,
  `client_name` varchar(200) NOT NULL,
  `redirect_uris` json NOT NULL,
  `created_at` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `client_id` (`client_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_oauthtoken` (
  `id` int NOT NULL AUTO_INCREMENT,
  `access_token_hash` varchar(64) NOT NULL,
  `refresh_token_hash` varchar(64) NOT NULL,
  `family_id` varchar(36) NOT NULL,
  `resource` varchar(500) NOT NULL,
  `access_expires_at` datetime(6) NOT NULL,
  `refresh_expires_at` datetime(6) NOT NULL,
  `created_at` datetime(6) NOT NULL,
  `last_used_at` datetime(6) DEFAULT NULL,
  `revoked_at` datetime(6) DEFAULT NULL,
  `client_id` int NOT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `access_token_hash` (`access_token_hash`),
  UNIQUE KEY `refresh_token_hash` (`refresh_token_hash`),
  KEY `core_oauthtoken_client_id_b311b6d0_fk_core_oauthclient_id` (`client_id`),
  KEY `core_oauthtoken_user_id_117c5a4d_fk_auth_user_id` (`user_id`),
  KEY `core_oauthtoken_family_id_00754683` (`family_id`),
  CONSTRAINT `core_oauthtoken_client_id_b311b6d0_fk_core_oauthclient_id` FOREIGN KEY (`client_id`) REFERENCES `core_oauthclient` (`id`),
  CONSTRAINT `core_oauthtoken_user_id_117c5a4d_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_payoutsnooze` (
  `id` int NOT NULL AUTO_INCREMENT,
  `payout_type` varchar(10) NOT NULL,
  `remind_on` date NOT NULL,
  `snoozed_at` datetime(6) NOT NULL,
  `event_id` int NOT NULL,
  `snoozed_by_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payout_snooze_unique` (`event_id`,`payout_type`),
  KEY `core_payoutsnooze_snoozed_by_id_6db8a23b_fk_auth_user_id` (`snoozed_by_id`),
  CONSTRAINT `core_payoutsnooze_event_id_e03bffc4_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `core_payoutsnooze_snoozed_by_id_6db8a23b_fk_auth_user_id` FOREIGN KEY (`snoozed_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_readinessdismissal` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(40) NOT NULL,
  `subject` varchar(60) NOT NULL,
  `dismissed_at` datetime(6) NOT NULL,
  `dismissed_by_id` int NOT NULL,
  `event_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `readiness_dismissal_unique` (`event_id`,`code`,`subject`),
  KEY `core_readinessdismissal_dismissed_by_id_d10091c0_fk_auth_user_id` (`dismissed_by_id`),
  CONSTRAINT `core_readinessdismissal_dismissed_by_id_d10091c0_fk_auth_user_id` FOREIGN KEY (`dismissed_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `core_readinessdismissal_event_id_e66d8c2b_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `core_seasonsettings` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `is_active` tinyint(1) NOT NULL,
  `match_play_event_id` int NOT NULL,
  `member_event_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `core_seasonsettings_match_play_event_id_e203d31e_fk_events_ev` (`match_play_event_id`),
  KEY `core_seasonsettings_member_event_id_ad380e4b_fk_events_event_id` (`member_event_id`),
  CONSTRAINT `core_seasonsettings_match_play_event_id_e203d31e_fk_events_ev` FOREIGN KEY (`match_play_event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `core_seasonsettings_member_event_id_ad380e4b_fk_events_event_id` FOREIGN KEY (`member_event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `courses_course` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(100) NOT NULL,
  `number_of_holes` int NOT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `color` varchar(7) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `courses_hole` (
  `id` int NOT NULL AUTO_INCREMENT,
  `hole_number` int NOT NULL,
  `par` int NOT NULL,
  `course_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_course_holenumber` (`course_id`,`hole_number`),
  CONSTRAINT `courses_hole_course_id_140ed521_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `courses_tee` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(20) NOT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `course_id` int NOT NULL,
  `color` varchar(7) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_course_tee` (`course_id`,`name`),
  CONSTRAINT `courses_tee_course_id_33b00090_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `damcup_damcup` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `good_guys` decimal(3,1) NOT NULL,
  `bad_guys` decimal(3,1) NOT NULL,
  `site` varchar(30) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_season` (`season`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `damcup_seasonlongpoints` (
  `id` int NOT NULL AUTO_INCREMENT,
  `gross_points` int NOT NULL,
  `net_points` int NOT NULL,
  `event_id` int NOT NULL,
  `player_id` int NOT NULL,
  `additional_info` varchar(30) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_slp` (`event_id`,`player_id`),
  KEY `damcup_seasonlongpoints_player_id_eee82fda_fk_register_player_id` (`player_id`),
  CONSTRAINT `damcup_seasonlongpoints_event_id_fd30a4cc_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `damcup_seasonlongpoints_player_id_eee82fda_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `django_admin_log` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action_time` datetime(6) NOT NULL,
  `object_id` longtext,
  `object_repr` varchar(200) NOT NULL,
  `action_flag` smallint unsigned NOT NULL,
  `change_message` longtext NOT NULL,
  `content_type_id` int DEFAULT NULL,
  `user_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `django_admin_log_content_type_id_c4bce8eb_fk_django_co` (`content_type_id`),
  KEY `django_admin_log_user_id_c564eba6_fk_auth_user_id` (`user_id`),
  CONSTRAINT `django_admin_log_content_type_id_c4bce8eb_fk_django_co` FOREIGN KEY (`content_type_id`) REFERENCES `django_content_type` (`id`),
  CONSTRAINT `django_admin_log_user_id_c564eba6_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `django_admin_log_chk_1` CHECK ((`action_flag` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `django_content_type` (
  `id` int NOT NULL AUTO_INCREMENT,
  `app_label` varchar(100) NOT NULL,
  `model` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `django_content_type_app_label_model_76bd3d3b_uniq` (`app_label`,`model`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `django_migrations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `app` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `applied` datetime(6) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `django_session` (
  `session_key` varchar(40) NOT NULL,
  `session_data` longtext NOT NULL,
  `expire_date` datetime(6) NOT NULL,
  PRIMARY KEY (`session_key`),
  KEY `django_session_expire_date_a5c62663` (`expire_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `django_site` (
  `id` int NOT NULL AUTO_INCREMENT,
  `domain` varchar(100) NOT NULL,
  `name` varchar(50) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `django_site_domain_a2e37b91_uniq` (`domain`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_clubdocumentcode` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(6) NOT NULL,
  `display_name` varchar(100) NOT NULL,
  `location` varchar(50) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_document` (
  `id` int NOT NULL AUTO_INCREMENT,
  `document_type` varchar(1) NOT NULL,
  `year` int DEFAULT NULL,
  `title` varchar(120) NOT NULL,
  `file` varchar(100) DEFAULT NULL,
  `created_by` varchar(100) NOT NULL,
  `last_update` datetime(6) NOT NULL,
  `event_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `documents_document_event_id_092d90df_fk_events_event_id` (`event_id`),
  CONSTRAINT `documents_document_event_id_092d90df_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_documenttag` (
  `id` int NOT NULL AUTO_INCREMENT,
  `document_id` int NOT NULL,
  `tag_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `documents_documentta_document_id_4813a4bb_fk_documents` (`document_id`),
  KEY `documents_documenttag_tag_id_1e0d1a27_fk_content_tag_id` (`tag_id`),
  CONSTRAINT `documents_documentta_document_id_4813a4bb_fk_documents` FOREIGN KEY (`document_id`) REFERENCES `documents_document` (`id`),
  CONSTRAINT `documents_documenttag_tag_id_1e0d1a27_fk_content_tag_id` FOREIGN KEY (`tag_id`) REFERENCES `content_tag` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_photo` (
  `id` int NOT NULL AUTO_INCREMENT,
  `year` int NOT NULL,
  `player_id` int DEFAULT NULL,
  `caption` varchar(240) DEFAULT NULL,
  `raw_image` varchar(100) NOT NULL,
  `created_by` varchar(100) NOT NULL,
  `last_update` datetime(6) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_phototag` (
  `id` int NOT NULL AUTO_INCREMENT,
  `document_id` int NOT NULL,
  `tag_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `documents_phototag_document_id_be11b4c2_fk_documents_photo_id` (`document_id`),
  KEY `documents_phototag_tag_id_074fe210_fk_content_tag_id` (`tag_id`),
  CONSTRAINT `documents_phototag_document_id_be11b4c2_fk_documents_photo_id` FOREIGN KEY (`document_id`) REFERENCES `documents_photo` (`id`),
  CONSTRAINT `documents_phototag_tag_id_074fe210_fk_content_tag_id` FOREIGN KEY (`tag_id`) REFERENCES `content_tag` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `documents_staticdocument` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(6) NOT NULL,
  `document_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`),
  KEY `documents_staticdocu_document_id_5dd401fa_fk_documents` (`document_id`),
  CONSTRAINT `documents_staticdocu_document_id_5dd401fa_fk_documents` FOREIGN KEY (`document_id`) REFERENCES `documents_document` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_event` (
  `id` int NOT NULL AUTO_INCREMENT,
  `event_type` varchar(1) NOT NULL,
  `name` varchar(100) NOT NULL,
  `rounds` int DEFAULT NULL,
  `registration_type` varchar(1) NOT NULL,
  `skins_type` varchar(1) DEFAULT NULL,
  `minimum_signup_group_size` int DEFAULT NULL,
  `maximum_signup_group_size` int DEFAULT NULL,
  `group_size` int DEFAULT NULL,
  `total_groups` int DEFAULT NULL,
  `start_type` varchar(2) DEFAULT NULL,
  `can_choose` tinyint(1) NOT NULL,
  `ghin_required` tinyint(1) NOT NULL,
  `season_points` int DEFAULT NULL,
  `notes` longtext,
  `start_date` date NOT NULL,
  `start_time` varchar(40) DEFAULT NULL,
  `signup_start` datetime(6) DEFAULT NULL,
  `signup_end` datetime(6) DEFAULT NULL,
  `payments_end` datetime(6) DEFAULT NULL,
  `registration_maximum` int DEFAULT NULL,
  `portal_url` varchar(240) DEFAULT NULL,
  `external_url` varchar(255) DEFAULT NULL,
  `status` varchar(1) NOT NULL,
  `season` int NOT NULL,
  `tee_time_splits` varchar(10) DEFAULT NULL,
  `default_tag_id` int DEFAULT NULL,
  `starter_time_interval` int NOT NULL,
  `team_size` int NOT NULL,
  `priority_signup_start` datetime(6) DEFAULT NULL,
  `age_restriction` int DEFAULT NULL,
  `age_restriction_type` varchar(1) NOT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `signup_waves` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_name_startdate` (`name`,`start_date`),
  KEY `events_event_default_tag_id_7ab38873_fk_content_tag_id` (`default_tag_id`),
  CONSTRAINT `events_event_default_tag_id_7ab38873_fk_content_tag_id` FOREIGN KEY (`default_tag_id`) REFERENCES `content_tag` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_event_courses` (
  `id` int NOT NULL AUTO_INCREMENT,
  `event_id` int NOT NULL,
  `course_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `events_event_courses_event_id_course_id_23d4ede3_uniq` (`event_id`,`course_id`),
  KEY `events_event_courses_course_id_8235b4ea_fk_courses_course_id` (`course_id`),
  CONSTRAINT `events_event_courses_course_id_8235b4ea_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`),
  CONSTRAINT `events_event_courses_event_id_14e41bfc_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_eventfee` (
  `id` int NOT NULL AUTO_INCREMENT,
  `amount` decimal(5,2) NOT NULL,
  `is_required` tinyint(1) NOT NULL,
  `display_order` int NOT NULL,
  `event_id` int NOT NULL,
  `fee_type_id` int NOT NULL,
  `override_amount` decimal(5,2) DEFAULT NULL,
  `override_restriction` varchar(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_feetype` (`event_id`,`fee_type_id`),
  KEY `events_eventfee_fee_type_id_f93e34d4_fk_events_feetype_id` (`fee_type_id`),
  CONSTRAINT `events_eventfee_event_id_45b03490_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `events_eventfee_fee_type_id_f93e34d4_fk_events_feetype_id` FOREIGN KEY (`fee_type_id`) REFERENCES `events_feetype` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_eventfeeoverride` (
  `id` int NOT NULL AUTO_INCREMENT,
  `amount` decimal(5,2) NOT NULL,
  `restriction` varchar(20) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_eventpairing` (
  `id` int NOT NULL AUTO_INCREMENT,
  `tee_time` varchar(20) NOT NULL,
  `group_ggid` varchar(10) NOT NULL,
  `pairing_group_id` varchar(22) NOT NULL,
  `course_id` int NOT NULL,
  `event_id` int NOT NULL,
  `hole_id` int NOT NULL,
  `player_id` int NOT NULL,
  `round_id` int NOT NULL,
  `tee_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_round_player_pairing` (`round_id`,`player_id`),
  KEY `events_eventpairing_course_id_01a4f502_fk_courses_course_id` (`course_id`),
  KEY `events_eventpairing_event_id_5d5840ee_fk_events_event_id` (`event_id`),
  KEY `events_eventpairing_hole_id_0e41f76d_fk_courses_hole_id` (`hole_id`),
  KEY `events_eventpairing_player_id_ff59f6dd_fk_register_player_id` (`player_id`),
  KEY `events_eventpairing_tee_id_46878772_fk_courses_tee_id` (`tee_id`),
  CONSTRAINT `events_eventpairing_course_id_01a4f502_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`),
  CONSTRAINT `events_eventpairing_event_id_5d5840ee_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `events_eventpairing_hole_id_0e41f76d_fk_courses_hole_id` FOREIGN KEY (`hole_id`) REFERENCES `courses_hole` (`id`),
  CONSTRAINT `events_eventpairing_player_id_ff59f6dd_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`),
  CONSTRAINT `events_eventpairing_round_id_ca898931_fk_events_round_id` FOREIGN KEY (`round_id`) REFERENCES `events_round` (`id`),
  CONSTRAINT `events_eventpairing_tee_id_46878772_fk_courses_tee_id` FOREIGN KEY (`tee_id`) REFERENCES `courses_tee` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_eventsession` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(60) NOT NULL,
  `registration_limit` int NOT NULL,
  `display_order` int NOT NULL,
  `event_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_session_name` (`event_id`,`name`),
  UNIQUE KEY `unique_event_session_order` (`event_id`,`display_order`),
  CONSTRAINT `events_eventsession_event_id_0fdc500c_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_eventsessionfee` (
  `id` int NOT NULL AUTO_INCREMENT,
  `amount` decimal(5,2) NOT NULL,
  `event_fee_id` int NOT NULL,
  `session_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_session_eventfee` (`session_id`,`event_fee_id`),
  KEY `events_eventsessionf_event_fee_id_a799ea44_fk_events_ev` (`event_fee_id`),
  CONSTRAINT `events_eventsessionf_event_fee_id_a799ea44_fk_events_ev` FOREIGN KEY (`event_fee_id`) REFERENCES `events_eventfee` (`id`),
  CONSTRAINT `events_eventsessionf_session_id_a6510468_fk_events_ev` FOREIGN KEY (`session_id`) REFERENCES `events_eventsession` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_feetype` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(30) NOT NULL,
  `code` varchar(3) NOT NULL,
  `restriction` varchar(20) NOT NULL,
  `payout` varchar(12) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_historicalevent` (
  `id` int NOT NULL,
  `event_type` varchar(1) NOT NULL,
  `name` varchar(100) NOT NULL,
  `rounds` int DEFAULT NULL,
  `registration_type` varchar(1) NOT NULL,
  `skins_type` varchar(1) DEFAULT NULL,
  `minimum_signup_group_size` int DEFAULT NULL,
  `maximum_signup_group_size` int DEFAULT NULL,
  `group_size` int DEFAULT NULL,
  `total_groups` int DEFAULT NULL,
  `start_type` varchar(2) DEFAULT NULL,
  `can_choose` tinyint(1) NOT NULL,
  `ghin_required` tinyint(1) NOT NULL,
  `season_points` int DEFAULT NULL,
  `notes` longtext,
  `start_date` date NOT NULL,
  `start_time` varchar(40) DEFAULT NULL,
  `signup_start` datetime(6) DEFAULT NULL,
  `signup_end` datetime(6) DEFAULT NULL,
  `payments_end` datetime(6) DEFAULT NULL,
  `registration_maximum` int DEFAULT NULL,
  `portal_url` varchar(240) DEFAULT NULL,
  `external_url` varchar(255) DEFAULT NULL,
  `status` varchar(1) NOT NULL,
  `season` int NOT NULL,
  `history_id` int NOT NULL AUTO_INCREMENT,
  `history_date` datetime(6) NOT NULL,
  `history_change_reason` varchar(100) DEFAULT NULL,
  `history_type` varchar(1) NOT NULL,
  `history_user_id` int DEFAULT NULL,
  `tee_time_splits` varchar(10) DEFAULT NULL,
  `default_tag_id` int DEFAULT NULL,
  `starter_time_interval` int NOT NULL,
  `team_size` int NOT NULL,
  `priority_signup_start` datetime(6) DEFAULT NULL,
  `age_restriction` int DEFAULT NULL,
  `age_restriction_type` varchar(1) NOT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `signup_waves` int DEFAULT NULL,
  PRIMARY KEY (`history_id`),
  KEY `events_historicalevent_history_user_id_0daf8b9e_fk_auth_user_id` (`history_user_id`),
  KEY `events_historicalevent_id_50e649a3` (`id`),
  KEY `events_historicalevent_default_tag_id_2daa729e` (`default_tag_id`),
  KEY `events_historicalevent_history_date_a9a7e2f0` (`history_date`),
  CONSTRAINT `events_historicalevent_history_user_id_0daf8b9e_fk_auth_user_id` FOREIGN KEY (`history_user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_round` (
  `id` int NOT NULL AUTO_INCREMENT,
  `round_number` int NOT NULL,
  `round_date` date NOT NULL,
  `gg_id` varchar(22) NOT NULL,
  `event_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_roundnumber` (`event_id`,`round_number`),
  CONSTRAINT `events_round_event_id_d6aaded1_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_tournament` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(120) NOT NULL,
  `format` varchar(20) NOT NULL,
  `is_net` tinyint(1) NOT NULL,
  `gg_id` varchar(22) NOT NULL,
  `event_id` int NOT NULL,
  `round_id` int NOT NULL,
  `gg_spec_id` varchar(22) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_tournamentname` (`event_id`,`name`),
  KEY `events_tournament_round_id_843dc774_fk_events_round_id` (`round_id`),
  CONSTRAINT `events_tournament_event_id_593aa8e6_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `events_tournament_round_id_843dc774_fk_events_round_id` FOREIGN KEY (`round_id`) REFERENCES `events_round` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_tournamentpoints` (
  `id` int NOT NULL AUTO_INCREMENT,
  `position` int NOT NULL,
  `score` int DEFAULT NULL,
  `points` int NOT NULL,
  `details` varchar(120) DEFAULT NULL,
  `create_date` datetime(6) NOT NULL,
  `player_id` int NOT NULL,
  `tournament_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_points` (`tournament_id`,`player_id`),
  KEY `events_tournamentpoints_player_id_49895d91_fk_register_player_id` (`player_id`),
  CONSTRAINT `events_tournamentpoi_tournament_id_dfbfcfc0_fk_events_to` FOREIGN KEY (`tournament_id`) REFERENCES `events_tournament` (`id`),
  CONSTRAINT `events_tournamentpoints_player_id_49895d91_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `events_tournamentresult` (
  `id` int NOT NULL AUTO_INCREMENT,
  `flight` varchar(20) DEFAULT NULL,
  `position` int NOT NULL,
  `score` int DEFAULT NULL,
  `amount` decimal(6,2) NOT NULL,
  `details` varchar(120) DEFAULT NULL,
  `player_id` int NOT NULL,
  `tournament_id` int NOT NULL,
  `team_id` varchar(22) DEFAULT NULL,
  `create_date` datetime(6) DEFAULT NULL,
  `payout_date` datetime(6) DEFAULT NULL,
  `payout_status` varchar(10) DEFAULT NULL,
  `payout_to` varchar(10) DEFAULT NULL,
  `payout_type` varchar(10) DEFAULT NULL,
  `summary` varchar(120) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_tournament_player` (`tournament_id`,`player_id`),
  KEY `events_tournamentresult_player_id_c1e1318a_fk_register_player_id` (`player_id`),
  CONSTRAINT `events_tournamentres_tournament_id_bd275467_fk_events_to` FOREIGN KEY (`tournament_id`) REFERENCES `events_tournament` (`id`),
  CONSTRAINT `events_tournamentresult_player_id_c1e1318a_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `messaging_announcement` (
  `id` int NOT NULL AUTO_INCREMENT,
  `title` varchar(200) NOT NULL,
  `text` longtext NOT NULL,
  `starts` datetime(6) NOT NULL,
  `expires` datetime(6) NOT NULL,
  `visibility` varchar(1) NOT NULL,
  `event_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `messaging_announcement_event_id_e76d3ee5_fk_events_event_id` (`event_id`),
  CONSTRAINT `messaging_announcement_event_id_e76d3ee5_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `messaging_announcement_documents` (
  `id` int NOT NULL AUTO_INCREMENT,
  `announcement_id` int NOT NULL,
  `document_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `messaging_announcement_d_announcement_id_document_4bf0f623_uniq` (`announcement_id`,`document_id`),
  KEY `messaging_announceme_document_id_108ba2ac_fk_documents` (`document_id`),
  CONSTRAINT `messaging_announceme_announcement_id_f99653c9_fk_messaging` FOREIGN KEY (`announcement_id`) REFERENCES `messaging_announcement` (`id`),
  CONSTRAINT `messaging_announceme_document_id_108ba2ac_fk_documents` FOREIGN KEY (`document_id`) REFERENCES `documents_document` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `messaging_contactmessage` (
  `id` int NOT NULL AUTO_INCREMENT,
  `full_name` varchar(100) NOT NULL,
  `email` varchar(254) NOT NULL,
  `message_text` longtext NOT NULL,
  `message_date` datetime(6) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `messaging_historicalannouncement` (
  `id` int NOT NULL,
  `title` varchar(200) NOT NULL,
  `text` longtext NOT NULL,
  `starts` datetime(6) NOT NULL,
  `expires` datetime(6) NOT NULL,
  `visibility` varchar(1) NOT NULL,
  `history_id` int NOT NULL AUTO_INCREMENT,
  `history_date` datetime(6) NOT NULL,
  `history_change_reason` varchar(100) DEFAULT NULL,
  `history_type` varchar(1) NOT NULL,
  `event_id` int DEFAULT NULL,
  `history_user_id` int DEFAULT NULL,
  PRIMARY KEY (`history_id`),
  KEY `messaging_historical_history_user_id_58a07b0f_fk_auth_user` (`history_user_id`),
  KEY `messaging_historicalannouncement_id_609fc93f` (`id`),
  KEY `messaging_historicalannouncement_event_id_bd4eb910` (`event_id`),
  KEY `messaging_historicalannouncement_history_date_21ea4119` (`history_date`),
  CONSTRAINT `messaging_historical_history_user_id_58a07b0f_fk_auth_user` FOREIGN KEY (`history_user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `payments_directpayment` (
  `id` int NOT NULL AUTO_INCREMENT,
  `method` varchar(10) NOT NULL,
  `amount` decimal(7,2) NOT NULL,
  `paid_by` varchar(100) NOT NULL,
  `note` varchar(500) NOT NULL,
  `recorded_at` datetime(6) NOT NULL,
  `voided_at` datetime(6) DEFAULT NULL,
  `void_reason` varchar(500) DEFAULT NULL,
  `event_id` int NOT NULL,
  `recorded_by_id` int NOT NULL,
  `voided_by_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `payments_directpayment_event_id_f67a5f94_fk_events_event_id` (`event_id`),
  KEY `payments_directpayment_recorded_by_id_0f31b635_fk_auth_user_id` (`recorded_by_id`),
  KEY `payments_directpayment_voided_by_id_fc98360b_fk_auth_user_id` (`voided_by_id`),
  CONSTRAINT `payments_directpayment_event_id_f67a5f94_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `payments_directpayment_recorded_by_id_0f31b635_fk_auth_user_id` FOREIGN KEY (`recorded_by_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `payments_directpayment_voided_by_id_fc98360b_fk_auth_user_id` FOREIGN KEY (`voided_by_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `payments_payment` (
  `id` int NOT NULL AUTO_INCREMENT,
  `payment_code` varchar(40) NOT NULL,
  `payment_key` varchar(100) DEFAULT NULL,
  `payment_amount` decimal(5,2) NOT NULL,
  `transaction_fee` decimal(4,2) NOT NULL,
  `notification_type` varchar(1) DEFAULT NULL,
  `confirmed` tinyint(1) NOT NULL,
  `event_id` int NOT NULL,
  `user_id` int NOT NULL,
  `payment_date` datetime(6) DEFAULT NULL,
  `confirm_date` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `payments_payment_event_id_1aa1e2db_fk_events_event_id` (`event_id`),
  KEY `payments_payment_user_id_f9db060a_fk_auth_user_id` (`user_id`),
  CONSTRAINT `payments_payment_event_id_1aa1e2db_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `payments_payment_user_id_f9db060a_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `payments_refund` (
  `id` int NOT NULL AUTO_INCREMENT,
  `refund_code` varchar(40) NOT NULL,
  `refund_amount` decimal(5,2) NOT NULL,
  `notes` longtext,
  `confirmed` tinyint(1) NOT NULL,
  `refund_date` datetime(6) DEFAULT NULL,
  `issuer_id` int NOT NULL,
  `payment_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payments_refund_refund_code_6c17c9b1_uniq` (`refund_code`),
  KEY `payments_refund_issuer_id_6e9e523c_fk_auth_user_id` (`issuer_id`),
  KEY `payments_refund_payment_id_a70693f7_fk_payments_payment_id` (`payment_id`),
  CONSTRAINT `payments_refund_issuer_id_6e9e523c_fk_auth_user_id` FOREIGN KEY (`issuer_id`) REFERENCES `auth_user` (`id`),
  CONSTRAINT `payments_refund_payment_id_a70693f7_fk_payments_payment_id` FOREIGN KEY (`payment_id`) REFERENCES `payments_payment` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `policies_historicalpolicy` (
  `id` int NOT NULL,
  `policy_type` varchar(1) NOT NULL,
  `title` varchar(120) NOT NULL,
  `description` longtext NOT NULL,
  `history_id` int NOT NULL AUTO_INCREMENT,
  `history_date` datetime(6) NOT NULL,
  `history_change_reason` varchar(100) DEFAULT NULL,
  `history_type` varchar(1) NOT NULL,
  `history_user_id` int DEFAULT NULL,
  PRIMARY KEY (`history_id`),
  KEY `policies_historicalp_history_user_id_39dd86e3_fk_auth_user` (`history_user_id`),
  KEY `policies_historicalpolicy_id_0defee55` (`id`),
  KEY `policies_historicalpolicy_history_date_b3c9b710` (`history_date`),
  CONSTRAINT `policies_historicalp_history_user_id_39dd86e3_fk_auth_user` FOREIGN KEY (`history_user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `policies_policy` (
  `id` int NOT NULL AUTO_INCREMENT,
  `policy_type` varchar(1) NOT NULL,
  `title` varchar(120) NOT NULL,
  `description` longtext NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_historicalplayer` (
  `id` int NOT NULL,
  `first_name` varchar(30) NOT NULL,
  `last_name` varchar(30) NOT NULL,
  `email` varchar(200) NOT NULL,
  `phone_number` varchar(20) DEFAULT NULL,
  `ghin` varchar(8) DEFAULT NULL,
  `tee` varchar(8) NOT NULL,
  `birth_date` date DEFAULT NULL,
  `save_last_card` tinyint(1) NOT NULL,
  `stripe_customer_id` varchar(40) DEFAULT NULL,
  `history_id` int NOT NULL AUTO_INCREMENT,
  `history_date` datetime(6) NOT NULL,
  `history_change_reason` varchar(100) DEFAULT NULL,
  `history_type` varchar(1) NOT NULL,
  `history_user_id` int DEFAULT NULL,
  `profile_picture_id` int DEFAULT NULL,
  `is_member` tinyint(1) NOT NULL,
  `last_season` int DEFAULT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  PRIMARY KEY (`history_id`),
  KEY `register_historicalp_history_user_id_0ecc3634_fk_auth_user` (`history_user_id`),
  KEY `register_historicalplayer_id_96dd4e75` (`id`),
  KEY `register_historicalplayer_email_0b3988a9` (`email`),
  KEY `register_historicalplayer_ghin_ed05efc7` (`ghin`),
  KEY `register_historicalplayer_profile_picture_id_b25c50f1` (`profile_picture_id`),
  KEY `register_historicalplayer_history_date_ba343c7f` (`history_date`),
  KEY `register_historicalplayer_user_id_id_db3f2e98` (`user_id`),
  CONSTRAINT `register_historicalp_history_user_id_0ecc3634_fk_auth_user` FOREIGN KEY (`history_user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_player` (
  `id` int NOT NULL AUTO_INCREMENT,
  `first_name` varchar(30) NOT NULL,
  `last_name` varchar(30) NOT NULL,
  `email` varchar(200) NOT NULL,
  `phone_number` varchar(20) DEFAULT NULL,
  `ghin` varchar(8) DEFAULT NULL,
  `tee` varchar(8) NOT NULL,
  `birth_date` date DEFAULT NULL,
  `save_last_card` tinyint(1) NOT NULL,
  `stripe_customer_id` varchar(40) DEFAULT NULL,
  `profile_picture_id` int DEFAULT NULL,
  `is_member` tinyint(1) NOT NULL,
  `last_season` int DEFAULT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `user_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `email` (`email`),
  UNIQUE KEY `ghin` (`ghin`),
  KEY `register_player_profile_picture_id_9c81c697_fk_documents` (`profile_picture_id`),
  KEY `register_player_user_id_93b5e2fa_fk_auth_user_id` (`user_id`),
  CONSTRAINT `register_player_profile_picture_id_9c81c697_fk_documents` FOREIGN KEY (`profile_picture_id`) REFERENCES `documents_photo` (`id`),
  CONSTRAINT `register_player_user_id_93b5e2fa_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_player_favorites` (
  `id` int NOT NULL AUTO_INCREMENT,
  `from_player_id` int NOT NULL,
  `to_player_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `register_player_favorite_from_player_id_to_player_ee8a4118_uniq` (`from_player_id`,`to_player_id`),
  KEY `register_player_favo_to_player_id_239a6320_fk_register_` (`to_player_id`),
  CONSTRAINT `register_player_favo_from_player_id_124fe015_fk_register_` FOREIGN KEY (`from_player_id`) REFERENCES `register_player` (`id`),
  CONSTRAINT `register_player_favo_to_player_id_239a6320_fk_register_` FOREIGN KEY (`to_player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_playerhandicap` (
  `id` int NOT NULL AUTO_INCREMENT,
  `season` int NOT NULL,
  `player_id` int DEFAULT NULL,
  `handicap` decimal(4,1) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_player_season_index` (`player_id`,`season`),
  CONSTRAINT `register_playerhandicap_player_id_979fd458_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_registration` (
  `id` int NOT NULL AUTO_INCREMENT,
  `signed_up_by` varchar(40) DEFAULT NULL,
  `expires` datetime(6) DEFAULT NULL,
  `notes` longtext,
  `created_date` datetime(6) NOT NULL,
  `course_id` int DEFAULT NULL,
  `event_id` int NOT NULL,
  `user_id` int DEFAULT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `register_registration_course_id_1cb715a7_fk_courses_course_id` (`course_id`),
  KEY `register_registration_event_id_db73ed9d_fk_events_event_id` (`event_id`),
  KEY `register_registration_user_id_cad1f4f7_fk_auth_user_id` (`user_id`),
  CONSTRAINT `register_registration_course_id_1cb715a7_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`),
  CONSTRAINT `register_registration_event_id_db73ed9d_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `register_registration_user_id_cad1f4f7_fk_auth_user_id` FOREIGN KEY (`user_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_registrationchangelog` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action` varchar(20) NOT NULL,
  `is_admin` tinyint(1) NOT NULL,
  `details` json NOT NULL,
  `created_date` datetime(6) NOT NULL,
  `actor_id` int NOT NULL,
  `event_id` int NOT NULL,
  `registration_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `register_registrationchangelog_actor_id_5c5c50f4_fk_auth_user_id` (`actor_id`),
  KEY `register_registratio_event_id_8a80b18b_fk_events_ev` (`event_id`),
  KEY `register_registratio_registration_id_32cba256_fk_register_` (`registration_id`),
  CONSTRAINT `register_registratio_event_id_8a80b18b_fk_events_ev` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `register_registratio_registration_id_32cba256_fk_register_` FOREIGN KEY (`registration_id`) REFERENCES `register_registration` (`id`),
  CONSTRAINT `register_registrationchangelog_actor_id_5c5c50f4_fk_auth_user_id` FOREIGN KEY (`actor_id`) REFERENCES `auth_user` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_registrationfee` (
  `id` int NOT NULL AUTO_INCREMENT,
  `is_paid` tinyint(1) NOT NULL,
  `event_fee_id` int NOT NULL,
  `payment_id` int NOT NULL,
  `registration_slot_id` int DEFAULT NULL,
  `amount` decimal(5,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `register_registratio_event_fee_id_a152bef1_fk_events_ev` (`event_fee_id`),
  KEY `register_registratio_payment_id_17873841_fk_payments_` (`payment_id`),
  KEY `register_registratio_registration_slot_id_4aa43ed5_fk_register_` (`registration_slot_id`),
  CONSTRAINT `register_registratio_event_fee_id_a152bef1_fk_events_ev` FOREIGN KEY (`event_fee_id`) REFERENCES `events_eventfee` (`id`),
  CONSTRAINT `register_registratio_payment_id_17873841_fk_payments_` FOREIGN KEY (`payment_id`) REFERENCES `payments_payment` (`id`),
  CONSTRAINT `register_registratio_registration_slot_id_4aa43ed5_fk_register_` FOREIGN KEY (`registration_slot_id`) REFERENCES `register_registrationslot` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `register_registrationslot` (
  `id` int NOT NULL AUTO_INCREMENT,
  `starting_order` int NOT NULL,
  `slot` int NOT NULL,
  `status` varchar(1) NOT NULL,
  `event_id` int NOT NULL,
  `hole_id` int DEFAULT NULL,
  `player_id` int DEFAULT NULL,
  `registration_id` int DEFAULT NULL,
  `gg_id` varchar(22) DEFAULT NULL,
  `session_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_player_registration` (`event_id`,`player_id`),
  KEY `register_registrationslot_hole_id_b721f47c_fk_courses_hole_id` (`hole_id`),
  KEY `register_registratio_player_id_6b508a2c_fk_register_` (`player_id`),
  KEY `register_registratio_registration_id_de60973f_fk_register_` (`registration_id`),
  KEY `register_registratio_session_id_b91dba88_fk_events_ev` (`session_id`),
  CONSTRAINT `register_registratio_player_id_6b508a2c_fk_register_` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`),
  CONSTRAINT `register_registratio_registration_id_de60973f_fk_register_` FOREIGN KEY (`registration_id`) REFERENCES `register_registration` (`id`),
  CONSTRAINT `register_registratio_session_id_b91dba88_fk_events_ev` FOREIGN KEY (`session_id`) REFERENCES `events_eventsession` (`id`),
  CONSTRAINT `register_registrationslot_event_id_26bdaa11_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `register_registrationslot_hole_id_b721f47c_fk_courses_hole_id` FOREIGN KEY (`hole_id`) REFERENCES `courses_hole` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `scores_eventscore` (
  `id` int NOT NULL AUTO_INCREMENT,
  `score` int NOT NULL,
  `is_net` tinyint(1) NOT NULL,
  `hole_id` int NOT NULL,
  `scorecard_id` int NOT NULL,
  PRIMARY KEY (`id`),
  KEY `scores_eventscore_hole_id_a2a2ecc7_fk_courses_hole_id` (`hole_id`),
  KEY `scores_eventscore_scorecard_id_08c46884_fk_scores_ev` (`scorecard_id`),
  CONSTRAINT `scores_eventscore_hole_id_a2a2ecc7_fk_courses_hole_id` FOREIGN KEY (`hole_id`) REFERENCES `courses_hole` (`id`),
  CONSTRAINT `scores_eventscore_scorecard_id_08c46884_fk_scores_ev` FOREIGN KEY (`scorecard_id`) REFERENCES `scores_eventscorecard` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
CREATE TABLE `scores_eventscorecard` (
  `id` int NOT NULL AUTO_INCREMENT,
  `handicap_index` decimal(4,2) DEFAULT NULL,
  `course_handicap` int NOT NULL,
  `course_id` int DEFAULT NULL,
  `event_id` int NOT NULL,
  `player_id` int NOT NULL,
  `tee_id` int DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_event_scorecard` (`event_id`,`player_id`),
  KEY `scores_eventscorecard_course_id_33cb0cfc_fk_courses_course_id` (`course_id`),
  KEY `scores_eventscorecard_player_id_ff3c5858_fk_register_player_id` (`player_id`),
  KEY `scores_eventscorecard_tee_id_64309216_fk_courses_tee_id` (`tee_id`),
  CONSTRAINT `scores_eventscorecard_course_id_33cb0cfc_fk_courses_course_id` FOREIGN KEY (`course_id`) REFERENCES `courses_course` (`id`),
  CONSTRAINT `scores_eventscorecard_event_id_d80e1443_fk_events_event_id` FOREIGN KEY (`event_id`) REFERENCES `events_event` (`id`),
  CONSTRAINT `scores_eventscorecard_player_id_ff3c5858_fk_register_player_id` FOREIGN KEY (`player_id`) REFERENCES `register_player` (`id`),
  CONSTRAINT `scores_eventscorecard_tee_id_64309216_fk_courses_tee_id` FOREIGN KEY (`tee_id`) REFERENCES `courses_tee` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
SET FOREIGN_KEY_CHECKS = 1;
--> statement-breakpoint
-- The rows the API expects to exist: admin roles and club document slots.
INSERT INTO `auth_group` (`id`, `name`) VALUES
  (1, 'Event Admin'),
  (2, 'Club Admin'),
  (3, 'Board'),
  (4, 'Document Admin'),
  (5, 'Payouts'),
  (6, 'Starter');
--> statement-breakpoint
INSERT INTO `documents_clubdocumentcode` (`id`, `code`, `display_name`, `location`) VALUES
  (1, 'BYLAW', 'Club By-Laws', 'Home Page'),
  (2, 'CUP', 'Dam Cup Standings', 'Dam Cup Page'),
  (3, 'TUT1', 'Event Registration Guide', 'Home Page'),
  (4, 'TUT2', 'Event Scoring Guide', 'Home Page'),
  (5, 'HCP', 'Handicap Calculator', 'Home Page'),
  (6, 'SLPG', 'Season Long Points Gross Standings', 'SLP Page'),
  (7, 'SLPN', 'Season Long Points Net Standings', 'SLP Page'),
  (8, 'FIN', 'Treasurer Report', 'Home Page'),
  (9, 'SO', 'Special Order Information', 'Home Page'),
  (10, 'ACCTS', 'Special Order Accounts', 'Home Page');
