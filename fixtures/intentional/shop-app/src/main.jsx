import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import Home from "./pages/Home";
import Privacy from "./pages/Privacy";
import Checkout from "./pages/Checkout";

const router = createBrowserRouter([
  { path: "/", element: <Home /> },
  { path: "/privacy", element: <Privacy /> },
  { path: "/checkout", element: <Checkout /> },
]);

ReactDOM.createRoot(document.getElementById("root")).render(<RouterProvider router={router} />);
