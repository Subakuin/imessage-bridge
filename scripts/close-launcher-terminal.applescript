-- Only close the single-tab Terminal window whose TTY launched this command.
-- Wait for the launcher to exit, then recheck identity and that no new command is busy.
on run argv
  set launcherTTY to item 1 of argv
  set launcherPID to (item 2 of argv) as integer
  if launcherPID < 2 then return
  set launcherPID to launcherPID as text
  if application "Terminal" is not running then return
  tell application "Terminal"
    set targetID to missing value
    repeat with terminalWindow in windows
      if (count of tabs of terminalWindow) is 1 then
        if tty of tab 1 of terminalWindow is launcherTTY then
          set targetID to id of terminalWindow
          exit repeat
        end if
      end if
    end repeat
    if targetID is missing value then return
  end tell
  set launcherExited to false
  repeat 100 times
    try
      do shell script "/bin/kill -0 " & launcherPID & " 2>/dev/null"
    on error
      set launcherExited to true
      exit repeat
    end try
    delay 0.1
  end repeat
  if not launcherExited then return
  delay 0.3
  tell application "Terminal"
    if not (exists window id targetID) then return
    set terminalWindow to window id targetID
    if (count of tabs of terminalWindow) is not 1 then return
    if tty of tab 1 of terminalWindow is not launcherTTY then return
    if busy of tab 1 of terminalWindow then return
    repeat with processName in (processes of tab 1 of terminalWindow)
      if (processName as text) is not in {"login", "bash", "zsh", "sh", "fish", "tcsh", "csh", "-bash", "-zsh", "-sh", "/bin/bash", "/bin/zsh", "/bin/sh"} then return
    end repeat
    close terminalWindow saving no
  end tell
end run
