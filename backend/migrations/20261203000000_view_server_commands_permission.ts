import type { Knex } from 'knex';

const PERMISSION = 'view_server_commands';

export async function up(knex: Knex): Promise<void> {
  await knex('admin_permissions').insert({
    permission_key: PERMISSION,
    permission_name: 'View Server Commands',
    description: 'See the log of commands run on the game server (secrets hidden)',
    category: 'Monitoring',
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex('admin_permissions').where('permission_key', PERMISSION).del();
}
