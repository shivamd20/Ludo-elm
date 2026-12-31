declare module "*.elm" {
  export const Elm: {
    Main: {
      init(options: { flags: unknown }): {
        ports: {
          outgoing: { subscribe(f: (msg: any) => void): void };
          socketEvents: { send(event: unknown): void };
          copied: { send(ok: boolean): void };
        };
      };
    };
  };
}
