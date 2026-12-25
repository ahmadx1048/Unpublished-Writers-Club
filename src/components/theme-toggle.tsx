"use client";

import { useEffect, useState } from "react";
import { Moon, Palette, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const [palette, setPalette] = useState<"blue" | "amethyst">("blue");

  useEffect(() => {
    const savedMode = localStorage.getItem("unpublished-theme");
    if (savedMode === "light") {
      document.documentElement.classList.remove("dark");
    } else {
      document.documentElement.classList.add("dark");
    }

    const savedPalette = localStorage.getItem("unpublished-palette");
    if (savedPalette === "amethyst") {
      document.documentElement.setAttribute("data-palette", "amethyst");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPalette("amethyst");
    } else {
      document.documentElement.removeAttribute("data-palette");
    }
  }, []);

  function toggleMode() {
    const isDark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("unpublished-theme", isDark ? "dark" : "light");
  }

  function togglePalette() {
    const next = palette === "blue" ? "amethyst" : "blue";
    if (next === "amethyst") {
      document.documentElement.setAttribute("data-palette", "amethyst");
    } else {
      document.documentElement.removeAttribute("data-palette");
    }
    localStorage.setItem("unpublished-palette", next);
    setPalette(next);
  }

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={togglePalette}
        aria-label="Switch theme palette"
        className="h-8 gap-1.5 px-2.5 text-xs"
      >
        <Palette className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">
          {palette === "blue" ? "Blue Slate" : "Amethyst Haze"}
        </span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={toggleMode}
        aria-label="Toggle color theme"
        className="px-2"
      >
        <Sun className="hidden h-4 w-4 dark:block" />
        <Moon className="block h-4 w-4 dark:hidden" />
      </Button>
    </div>
  );
}
