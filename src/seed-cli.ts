import { seed } from "./seed";
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error("Set MONGODB_URI");
console.log(await seed(uri));
