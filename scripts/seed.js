import 'dotenv/config';
import { ensureBootstrap, prisma } from '../src/db.js';

async function main() {
  await ensureBootstrap();
  console.log('Seed tamamlandı');
}

main()
  .catch(error => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
