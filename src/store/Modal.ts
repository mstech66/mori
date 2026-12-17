import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface ModalData {
  id?: string | number;
  title?: string | null;
  content?: string | null;
  color?: string;
  type?: "text" | "photo";
  photoHeight?: number | string;
  imageUrl?: string | null;
  images?: string[];
  date?: string;
  time?: string;
  tag?: string;
  pinned?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface ModalSize {
  width: number;
  height: number;
}

export interface ModalState {
  open: boolean;
  data: ModalData;
  alwaysOpenFullscreen: boolean;
  modalSize: ModalSize | null;
}

const initialState: ModalState = {
  open: false,
  data: {},
  alwaysOpenFullscreen: false,
  modalSize: null,
};

const modal = createSlice({
  name: "modal",
  initialState,
  reducers: {
    showModal(state, action: PayloadAction<{ data: ModalData }>) {
      state.open = true;
      state.data = action.payload.data;
    },
    hideModal(state) {
      state.open = false;
    },
    setAlwaysOpenFullscreen(state, action: PayloadAction<boolean>) {
      state.alwaysOpenFullscreen = action.payload;
    },
    setModalSize(state, action: PayloadAction<ModalSize | null>) {
      state.modalSize = action.payload;
    },
  },
});

export const modalActions = modal.actions;

export default modal.reducer;
