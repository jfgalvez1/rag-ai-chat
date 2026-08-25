import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 12;

// Fixed hash used when the email is unknown so compare cost stays similar.
const DUMMY_HASH =
  "$2b$10$4MACIleWBjCNmFyjDXl0pOcg6fJkSi/FgNCY.h5fce8Zsf0haZ/rW";

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plain: string,
  hash: string | null | undefined,
): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash || DUMMY_HASH);
  } catch {
    return false;
  }
}
