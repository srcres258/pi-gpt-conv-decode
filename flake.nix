{
  description = "pi-gpt-conv-decode — Pi coding agent extension development environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

    # Pi host CLI baseline for this project: 1.4.0.
    #
    # This pins only the development host. The extension itself declares a
    # compatible range in package.json so newer hosts (1.4.x / 1.5.x) also work.
    # Bump: edit the tag below, then `nix flake lock --update-input pi`.
    pi.url = "github:earendil-works/pi/v1.4.0";

    # pi's nixpkgs input is intentionally NOT followed. pi pins the nixpkgs it
    # is tested against, and following ours would change its derivation hash
    # (a full rebuild) for no benefit here.
  };

  outputs =
    {
      nixpkgs,
      pi,
      ...
    }:
    let
      # nixpkgs unstable dropped x86_64-darwin; these are the targets this
      # project actually needs to develop on.
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = nixpkgs.lib.genAttrs systems;

      mkDevShell =
        {
          pkgs,
          system,
          withPi,
        }:
        pkgs.mkShell {
          packages = [
            pkgs.nodejs_24
            pkgs.bun
            pkgs.git
            pkgs.jq
            pkgs.ripgrep
            pkgs.fd
            pkgs.nixfmt
          ]
          ++ nixpkgs.lib.optional withPi pi.packages.${system}.pi;

          shellHook = ''
            echo "pi-gpt-conv-decode dev shell"
            echo "  node $(node --version)  npm $(npm --version)  bun $(bun --version)"
            ${nixpkgs.lib.optionalString withPi ''
              echo "  pi   $(pi --version)  ($(command -v pi))"
            ''}
            if [ ! -d node_modules ]; then
              echo "  node_modules missing: run 'npm ci' (first run: 'npm install' to create package-lock.json)"
            fi
          '';
        };
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          # Full shell: Node/Bun toolchain plus the pinned Pi host CLI.
          default = mkDevShell {
            inherit pkgs system;
            withPi = true;
          };

          # Fast shell without the Pi CLI build, for when you only need
          # typecheck/test tooling or already have pi on PATH.
          toolchain = mkDevShell {
            inherit pkgs system;
            withPi = false;
          };
        }
      );

      packages = forAllSystems (system: {
        pi = pi.packages.${system}.pi;
      });

      formatter = forAllSystems (system: nixpkgs.legacyPackages.${system}.nixfmt);
    };
}
