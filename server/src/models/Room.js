import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, lowercase: true },
    // Pages of the board. Empty means the single default page (see pages.js); shapes carry a `page` id.
    pages: { type: [{ _id: false, id: String, name: String }], default: [] },
    seq: { type: Number, default: 0 }, // last realtime event number (HTTP transport)
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true }
);

export default mongoose.model('Room', roomSchema);
