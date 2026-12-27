import { MongoClient, type Collection, type ObjectId } from 'mongodb';

export const ROLES = ['CUSTOMER', 'RIDER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export interface Address {
  id: string;
  label: string;
  line1: string;
  line2: string;
  landmark: string;
  lat: number;
  lng: number;
}

export interface UserDoc {
  _id: ObjectId;
  phone: string;
  name: string;
  role: Role;
  addresses: Address[];
  createdAt: Date;
}

export interface SessionDoc {
  _id: string;
  userId: ObjectId;
  currentHash: string;
  previousHash: string | null;
  rotatedAt: Date;
  expiresAt: Date;
}

export interface Db {
  client: MongoClient;
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
}

export async function connectDb(uri: string): Promise<Db> {
  const client = new MongoClient(uri, { retryWrites: true, serverSelectionTimeoutMS: 10_000 });
  await client.connect();
  const db = client.db();
  const users = db.collection<UserDoc>('users');
  const sessions = db.collection<SessionDoc>('sessions');
  await Promise.all([
    users.createIndex({ phone: 1 }, { unique: true }),
    sessions.createIndex({ userId: 1 }),
    sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  return { client, users, sessions };
}
