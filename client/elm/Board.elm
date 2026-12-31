module Board exposing (Config, Msg(..), Position, idle, view)

{-| The 3D board, drawn by the <ludo-board> element in client/board/element.ts.
-}

import Game exposing (Color(..), Event)
import Html exposing (Html)
import Html.Attributes
import Html.Events
import Json.Decode as D
import Json.Encode as E


type alias Position =
    { seq : Int
    , events : List Event
    , colors : List Color
    , pawns : List (List Int)
    , turn : Int
    , dice : Int
    , playing : Bool
    }


type alias Config =
    { key : String
    , positions : List Position
    , view : Maybe Color
    , seat : Int
    , roll : Bool
    , legal : List Int
    , speed : Float
    , showcase : Bool
    }


type Msg
    = Settled Int
    | TappedPawn Int
    | TappedDie


{-| A decorative board for the menus.
-}
idle : Config
idle =
    { key = "showcase"
    , positions =
        [ { seq = 0
          , events = []
          , colors = [ Red, Green, Yellow, Blue ]
          , pawns = [ [ -1, 8, 23, 56 ], [ -1, -1, 30, 4 ], [ 56, 12, -1, 53 ], [ 0, -1, 17, 41 ] ]
          , turn = 2
          , dice = 6
          , playing = True
          }
        ]
    , view = Nothing
    , seat = -1
    , roll = False
    , legal = []
    , speed = 1
    , showcase = True
    }


view : Bool -> Config -> Html Msg
view muted config =
    Html.node "ludo-board"
        [ Html.Attributes.property "muted" (E.bool muted)
        , Html.Attributes.property "board" (encode config)
        , Html.Events.on "settled" (D.map Settled (D.field "detail" D.int))
        , Html.Events.on "pawn" (D.map TappedPawn (D.field "detail" D.int))
        , Html.Events.on "roll" (D.succeed TappedDie)
        ]
        []


encode : Config -> E.Value
encode c =
    E.object
        [ ( "key", E.string c.key )
        , ( "positions", E.list encodePosition c.positions )
        , ( "view", c.view |> Maybe.map (Game.colorName >> E.string) |> Maybe.withDefault E.null )
        , ( "seat", E.int c.seat )
        , ( "actions", E.object [ ( "roll", E.bool c.roll ), ( "legal", E.list E.int c.legal ) ] )
        , ( "speed", E.float c.speed )
        , ( "showcase", E.bool c.showcase )
        ]


encodePosition : Position -> E.Value
encodePosition p =
    E.object
        [ ( "seq", E.int p.seq )
        , ( "events", E.list Game.encodeEvent p.events )
        , ( "colors", E.list (Game.colorName >> E.string) p.colors )
        , ( "pawns", E.list (E.list E.int) p.pawns )
        , ( "turn", E.int p.turn )
        , ( "dice", E.int p.dice )
        , ( "playing", E.bool p.playing )
        ]
