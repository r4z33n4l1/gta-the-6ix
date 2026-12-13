import media from "./.build/media.json";
import { createWorker } from "./serve.js";

export default createWorker(media);
