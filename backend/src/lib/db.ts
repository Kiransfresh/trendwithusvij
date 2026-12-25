import { PrismaClient, Prisma } from '../../generated/prisma/index.js';

export { Prisma };
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;

/** Serialises quota and billing decisions for one user. */
export async function lockUser(tx: Tx, userId: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
}
