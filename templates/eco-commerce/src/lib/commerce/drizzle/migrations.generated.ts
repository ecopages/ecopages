import type { MigrationMeta } from 'drizzle-orm/migrator';

/** Written by `pnpm db:generate` from `migrations/`. Do not edit. */
// prettier-ignore
export const migrations: MigrationMeta[] = [
	{
		"sql": [
			"CREATE TABLE `cart_lines` (\n\t`cart_id` text NOT NULL,\n\t`variant_id` text NOT NULL,\n\t`quantity` integer NOT NULL,\n\t`position` integer NOT NULL,\n\tPRIMARY KEY(`cart_id`, `variant_id`),\n\tFOREIGN KEY (`cart_id`) REFERENCES `carts`(`id`) ON UPDATE no action ON DELETE cascade\n);\n",
			"\nCREATE TABLE `carts` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`updated_at` integer NOT NULL\n);\n",
			"\nCREATE INDEX `carts_updated_at_idx` ON `carts` (`updated_at`);",
			"\nCREATE TABLE `catalog_meta` (\n\t`key` text PRIMARY KEY NOT NULL,\n\t`value` text NOT NULL\n);\n",
			"\nCREATE TABLE `categories` (\n\t`id` integer PRIMARY KEY NOT NULL,\n\t`slug` text NOT NULL,\n\t`name` text NOT NULL,\n\t`position` integer NOT NULL,\n\t`collection_id` integer NOT NULL,\n\tFOREIGN KEY (`collection_id`) REFERENCES `collections`(`id`) ON UPDATE no action ON DELETE no action\n);\n",
			"\nCREATE UNIQUE INDEX `categories_slug_unique` ON `categories` (`slug`);",
			"\nCREATE INDEX `categories_collection_idx` ON `categories` (`collection_id`);",
			"\nCREATE TABLE `collections` (\n\t`id` integer PRIMARY KEY NOT NULL,\n\t`slug` text NOT NULL,\n\t`name` text NOT NULL,\n\t`tagline` text NOT NULL,\n\t`position` integer NOT NULL\n);\n",
			"\nCREATE UNIQUE INDEX `collections_slug_unique` ON `collections` (`slug`);",
			"\nCREATE TABLE `products` (\n\t`id` integer PRIMARY KEY NOT NULL,\n\t`slug` text NOT NULL,\n\t`name` text NOT NULL,\n\t`description` text NOT NULL,\n\t`price_cents` integer NOT NULL,\n\t`compare_at_cents` integer,\n\t`material` text NOT NULL,\n\t`finishes` text NOT NULL,\n\t`badge` text,\n\t`position` integer NOT NULL,\n\t`subcategory_id` integer NOT NULL,\n\tFOREIGN KEY (`subcategory_id`) REFERENCES `subcategories`(`id`) ON UPDATE no action ON DELETE no action\n);\n",
			"\nCREATE UNIQUE INDEX `products_slug_unique` ON `products` (`slug`);",
			"\nCREATE INDEX `products_subcategory_idx` ON `products` (`subcategory_id`,`position`);",
			"\nCREATE TABLE `subcategories` (\n\t`id` integer PRIMARY KEY NOT NULL,\n\t`slug` text NOT NULL,\n\t`name` text NOT NULL,\n\t`position` integer NOT NULL,\n\t`category_id` integer NOT NULL,\n\tFOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action\n);\n",
			"\nCREATE UNIQUE INDEX `subcategories_slug_unique` ON `subcategories` (`slug`);",
			"\nCREATE INDEX `subcategories_category_idx` ON `subcategories` (`category_id`);"
		],
		"bps": true,
		"folderMillis": 1795722118372,
		"hash": "925a9b205ef0f20d792a94ef9df702348dbe148eed165485f53fc3b012bdea21"
	}
];
