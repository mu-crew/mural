{
  description = "mural: Localhost web control plane over mu and murmur.";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      packageJson = builtins.fromJSON (builtins.readFile ./package.json);

      mural-package =
        {
          lib,
          buildNpmPackage,
          nodejs_26,
          python3,
        }:
        buildNpmPackage {
          pname = "mural";
          version = packageJson.version;

          nodejs = nodejs_26;

          src = lib.fileset.toSource {
            root = ./.;
            fileset = lib.fileset.unions [
              ./src
              ./docs
              ./package.json
              ./package-lock.json
              ./tsconfig.json
              ./tsup.config.ts
              ./vite.config.ts
              ./README.md
            ];
          };

          npmDepsFetcherVersion = 2;
          npmDepsHash = "sha256-QPTzTcCAg0WNet7zlugqGTDvuBkMuH99RvdTlRMdI3U=";

          nativeBuildInputs = [ python3 ];

          meta = {
            description = "Localhost web control plane over mu and murmur";
            homepage = "https://github.com/mu-crew/mural";
            license = lib.licenses.mit;
            mainProgram = "mural";
            platforms = lib.platforms.unix;
          };
        };

      inherit (nixpkgs) lib;
      systems = lib.systems.flakeExposed;
      forAllSystems = lib.genAttrs systems;
      nixpkgsFor = forAllSystems (system: nixpkgs.legacyPackages.${system});
    in
    {
      checks = forAllSystems (system: {
        inherit (self.packages.${system}) mural;
      });

      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgsFor.${system};
        in
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs_26
              pkgs.git
              pkgs.python3
            ];
          };
        }
      );

      formatter = forAllSystems (system: nixpkgsFor.${system}.nixfmt);

      packages = forAllSystems (
        system:
        let
          mural = nixpkgsFor.${system}.callPackage mural-package { };
        in
        {
          inherit mural;
          default = mural;
        }
      );

      overlays.default = final: _: {
        mural = final.callPackage mural-package { };
      };
    };
}
