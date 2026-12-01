import { handle, body } from "@/lib/api";
import { getProfile, saveProfile, type Profile } from "@/lib/profile";

export const dynamic = "force-dynamic";
export const GET = handle(() => getProfile());
export const PUT = handle(async (req: Request) => saveProfile(await body<Partial<Profile>>(req)));
