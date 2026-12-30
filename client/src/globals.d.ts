declare module "*.css";
declare module "*.jpg";
declare module "*.png" { const src: string; export default src; }
