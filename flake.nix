{
  description = "mural: T3 Code visual workflow recipes for mu.";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs =
    { self, nixpkgs }:
    let
      packageJson = builtins.fromJSON (builtins.readFile ./package.json);

      mural-package =
        {
          lib,
          stdenvNoCC,
        }:
        stdenvNoCC.mkDerivation {
          pname = "mural";
          version = packageJson.version;

          src = ./.;

          dontBuild = true;

          installPhase = ''
            runHook preInstall
            dest=$out/share/pi/mural
            mkdir -p $dest
            install -m 644 package.json README.md $dest/
            for d in skills prompts; do
              if [ -d "$d" ]; then cp -r "$d" $dest/; fi
            done
            runHook postInstall
          '';

          meta = {
            description = "T3 Code visual workflow recipes for mu";
            homepage = "https://github.com/mu-crew/mural";
            license = lib.licenses.mit;
            platforms = lib.platforms.all;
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
