import { faker } from '@faker-js/faker';
import { eq } from 'drizzle-orm';
import { auth } from './auth.server';
import { db } from './db.server';
import { posts, user } from './schema';

const email = 'admin@test.com';

if (await db.$count(user, eq(user.email, email))) {
	console.log(`${email} is already there, so nothing was seeded. Run \`pnpm db:reset\` to start over.`);
	process.exit();
}

const adminUser = await auth.api.signUpEmail({
	body: {
		email,
		password: 'password',
		name: 'Admin User',
	},
});

await db.insert(posts).values(
	Array.from({ length: 10 }, () => ({
		title: faker.lorem.sentence(),
		slug: faker.lorem.slug(),
		content: faker.lorem.paragraphs(3),
		excerpt: faker.lorem.paragraph(),
		published_at: faker.date.past(),
		authorId: adminUser.user.id,
	})),
);

console.log(`Seeded 10 posts. Sign in as ${email} / password`);
