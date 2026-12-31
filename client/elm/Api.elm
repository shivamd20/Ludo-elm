module Api exposing
    ( Feed
    , Game
    , Mine
    , Player
    , Recording
    , Stats
    , aboutRoom
    , createRoom
    , feed
    , mine
    , recording
    )

import Family exposing (Face)
import Game exposing (Color, Event)
import Http
import Json.Decode as D exposing (Decoder)
import Json.Encode as E
import Session exposing (Session)


type alias Player =
    { name : String
    , color : Color
    , place : Int
    , captures : Int
    , bot : Bool
    , you : Bool
    , face : Face
    , look : String
    , computer : Bool
    }


type alias Game =
    { code : String
    , quick : Bool
    , startedAt : Int
    , endedAt : Int
    , abandoned : Bool
    , rolls : Int
    , players : List Player
    }


type alias Stats =
    { played : Int, won : Int, captures : Int }


type alias Mine =
    { games : List Game, stats : Stats }


type alias Feed =
    { games : List Game, waiting : Int }


type alias Recording =
    { code : String
    , startedAt : Int
    , endedAt : Int
    , abandoned : Bool
    , each : Int
    , players : List Player
    , log : List Event
    }


createRoom : { solo : Bool, size : Int, each : Int } -> (Result Http.Error String -> msg) -> Cmd msg
createRoom { solo, size, each } toMsg =
    Http.post
        { url = "/api/rooms"
        , body = Http.jsonBody (E.object [ ( "size", E.int size ), ( "pawns", E.int each ), ( "solo", E.bool solo ) ])
        , expect = Http.expectJson toMsg (D.field "code" D.string)
        }


{-| Whether to ask visitors their name first: only for a private game that has not begun.
-}
aboutRoom : String -> (Result Http.Error { invitation : Bool } -> msg) -> Cmd msg
aboutRoom code toMsg =
    Http.get
        { url = "/api/rooms/" ++ code
        , expect =
            Http.expectJson toMsg
                (D.map2 (\kind status -> { invitation = kind == "private" && status == "lobby" })
                    (D.field "kind" D.string)
                    (D.field "status" D.string)
                )
        }


recording : String -> (Result Http.Error Recording -> msg) -> Cmd msg
recording code toMsg =
    Http.get { url = "/api/games/" ++ code, expect = Http.expectJson toMsg recordingDecoder }


mine : Session -> Maybe Int -> (Result Http.Error Mine -> msg) -> Cmd msg
mine session before toMsg =
    authorised session
        ("/api/mine" ++ page before)
        toMsg
        (D.map2 Mine (D.field "games" (D.list gameDecoder)) (D.field "stats" statsDecoder))


feed : Session -> Maybe Int -> (Result Http.Error Feed -> msg) -> Cmd msg
feed session before toMsg =
    authorised session
        ("/api/feed" ++ page before)
        toMsg
        (D.map2 Feed (D.field "games" (D.list gameDecoder)) (D.field "waiting" D.int))


page : Maybe Int -> String
page =
    Maybe.map (String.fromInt >> (++) "?before=") >> Maybe.withDefault ""


authorised : Session -> String -> (Result Http.Error a -> msg) -> Decoder a -> Cmd msg
authorised session url toMsg decoder =
    Http.request
        { method = "GET"
        , headers = [ Http.header "Authorization" ("Bearer " ++ session.token) ]
        , url = url
        , body = Http.emptyBody
        , expect = Http.expectJson toMsg decoder
        , timeout = Just 15000
        , tracker = Nothing
        }


playerDecoder : Decoder Player
playerDecoder =
    let
        -- Not in games recorded before the family joined.
        newer field decoder fallback =
            D.oneOf [ D.field field decoder, D.succeed fallback ]
    in
    D.map6 Player
        (D.field "name" D.string)
        (D.field "color" Game.colorDecoder)
        (D.field "place" D.int)
        (D.field "captures" D.int)
        (D.field "bot" D.bool)
        (newer "you" D.bool False)
        |> D.map2 (|>) (newer "face" Family.decoder Family.Dadaji)
        |> D.map2 (|>) (newer "look" D.string "classic")
        |> D.map2 (|>) (newer "computer" D.bool False)


gameDecoder : Decoder Game
gameDecoder =
    D.map7 Game
        (D.field "code" D.string)
        (D.field "kind" (D.map ((==) "quick") D.string))
        (D.field "startedAt" D.int)
        (D.field "endedAt" D.int)
        (D.field "abandoned" D.bool)
        (D.field "rolls" D.int)
        (D.field "players" (D.list playerDecoder))


statsDecoder : Decoder Stats
statsDecoder =
    D.map3 Stats
        (D.field "played" D.int)
        (D.field "won" D.int)
        (D.field "captures" D.int)


recordingDecoder : Decoder Recording
recordingDecoder =
    D.map7 Recording
        (D.field "code" D.string)
        (D.field "startedAt" D.int)
        (D.field "endedAt" D.int)
        (D.field "abandoned" D.bool)
        (D.oneOf [ D.field "each" D.int, D.succeed 4 ])
        (D.field "players" (D.list playerDecoder))
        (D.field "log" (D.list Game.eventDecoder))
