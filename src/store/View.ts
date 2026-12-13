import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type ActiveTab = "home" | "tasks" | "notes";

export interface ViewState {
  activeTab: ActiveTab;
}

const initialState: ViewState = {
  activeTab: "home",
};

const viewSlice = createSlice({
  name: "view",
  initialState,
  reducers: {
    setActiveTab(state, action: PayloadAction<ActiveTab>) {
      state.activeTab = action.payload;
    },
  },
});

export const viewActions = viewSlice.actions;
export default viewSlice.reducer;
