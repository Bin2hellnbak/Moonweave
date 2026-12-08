using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

/// <summary>
/// Saves and loads a game's progress through Moonweave.
/// On moonweave.net it uses the player's account when they're signed in, or their device when not.
/// In the Unity Editor and other builds it uses PlayerPrefs, so the game still works everywhere.
///
/// Save one string per game, e.g. JSON from JsonUtility:
///   MoonweaveSave.Save("molopony", JsonUtility.ToJson(progress));
///   MoonweaveSave.Load("molopony", json => { if (json != null) progress = JsonUtility.FromJson&lt;Progress&gt;(json); });
///
/// Game ids use only a-z, 0-9 and "-" (e.g. "molopony", "darts-together").
/// </summary>
public class MoonweaveSave : MonoBehaviour
{
    /// <summary>Raised when the player signs in or out while the game is open.
    /// Load again if you want to switch to the new account's progress.</summary>
    public static event Action AccountChanged;

    static MoonweaveSave instance;
    static int nextRequest;
    static readonly Dictionary<int, Action<string>> requests = new Dictionary<int, Action<string>>();

#if UNITY_WEBGL && !UNITY_EDITOR
    [DllImport("__Internal")] static extern void MoonweaveBridgeInit();
    [DllImport("__Internal")] static extern void MoonweaveBridgeHandlesAccountChanges();
    [DllImport("__Internal")] static extern int MoonweaveBridgeIsAvailable();
    [DllImport("__Internal")] static extern int MoonweaveBridgeIsSignedIn();
    [DllImport("__Internal")] static extern void MoonweaveBridgeLoad(string game, int requestId);
    [DllImport("__Internal")] static extern void MoonweaveBridgeLoadDeviceSave(string game, int requestId);
    [DllImport("__Internal")] static extern void MoonweaveBridgeSave(string game, string data);

    static bool OnMoonweave => MoonweaveBridgeIsAvailable() == 1;
#else
    static bool OnMoonweave => false;
#endif

    /// <summary>True when the game is running on moonweave.net, so saves go through Moonweave.</summary>
    public static bool IsAvailable => OnMoonweave;

    /// <summary>
    /// Call if the game loads the new account's progress itself when AccountChanged fires. The website
    /// then doesn't show its "reload the game" message.
    /// </summary>
    public static void HandleAccountChanges()
    {
        Setup();
#if UNITY_WEBGL && !UNITY_EDITOR
        if (OnMoonweave) MoonweaveBridgeHandlesAccountChanges();
#endif
    }

    /// <summary>True when the player is signed in to a Moonweave account.</summary>
    public static bool IsSignedIn
    {
        get
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            return OnMoonweave && MoonweaveBridgeIsSignedIn() == 1;
#else
            return false;
#endif
        }
    }

    /// <summary>Loads this game's progress. The callback gets null if there's no save yet.</summary>
    public static void Load(string game, Action<string> done)
    {
        Setup();
        if (!OnMoonweave)
        {
            done(PlayerPrefs.HasKey(Key(game)) ? PlayerPrefs.GetString(Key(game)) : null);
            return;
        }
#if UNITY_WEBGL && !UNITY_EDITOR
        int id = ++nextRequest;
        requests[id] = done;
        MoonweaveBridgeLoad(game, id);
#endif
    }

    /// <summary>
    /// When someone who played signed out signs in to an account that already has a save for this game,
    /// the save from this device is kept aside instead of being thrown away. This gives it to the
    /// callback (null if there isn't one), so the game can combine it with the account's save from Load.
    /// Save the combined result with Save, which also clears the kept-aside copy.
    /// </summary>
    public static void LoadDeviceSave(string game, Action<string> done)
    {
        Setup();
        if (!OnMoonweave)
        {
            done(null);
            return;
        }
#if UNITY_WEBGL && !UNITY_EDITOR
        int id = ++nextRequest;
        requests[id] = done;
        MoonweaveBridgeLoadDeviceSave(game, id);
#endif
    }

    /// <summary>
    /// Like Load, but if there's no Moonweave save yet, uses the game's old save (from before it
    /// used Moonweave) and saves that through Moonweave, so players keep their progress.
    /// readOldSave returns the old save as a string, or null if there isn't one.
    /// </summary>
    public static void LoadOrMoveOldSave(string game, Func<string> readOldSave, Action<string> done)
    {
        Load(game, data =>
        {
            if (data == null)
            {
                data = readOldSave();
                if (data != null) Save(game, data);
            }
            done(data);
        });
    }

    /// <summary>Saves this game's progress. Safe to call often: uploads are grouped together.</summary>
    public static void Save(string game, string data)
    {
        Setup();
        if (!OnMoonweave)
        {
            PlayerPrefs.SetString(Key(game), data);
            PlayerPrefs.Save();
            return;
        }
#if UNITY_WEBGL && !UNITY_EDITOR
        MoonweaveBridgeSave(game, data);
#endif
    }

    static string Key(string game) => "moonweave-save:" + game;

    static void Setup()
    {
        if (instance != null) return;
        // JavaScript replies to a GameObject by name, so it must be called "MoonweaveSave".
        var host = new GameObject("MoonweaveSave");
        instance = host.AddComponent<MoonweaveSave>();
        DontDestroyOnLoad(host);
#if UNITY_WEBGL && !UNITY_EDITOR
        if (OnMoonweave) MoonweaveBridgeInit();
#endif
    }

    // Called from Moonweave.jslib: "<request id>|<1 if there's a save>|<save data>".
    void OnLoaded(string message)
    {
        string[] parts = message.Split(new[] { '|' }, 3);
        if (parts.Length < 3 || !int.TryParse(parts[0], out int id)) return;
        if (!requests.TryGetValue(id, out Action<string> done)) return;
        requests.Remove(id);
        done(parts[1] == "1" ? parts[2] : null);
    }

    // Called from Moonweave.jslib.
    void OnAccountChanged(string _) => AccountChanged?.Invoke();
}
